import AVFoundation
import Foundation

// A successful drag or unchanged URL alone can't demonstrate the cancelled preview.
// Check the actual recorded screen, well away from Safari chrome and the links.
func check(_ movie: String, control: Bool) throws {
    let asset = AVURLAsset(url: URL(fileURLWithPath: movie))
    guard let track = asset.tracks(withMediaType: .video).first else {
        throw NSError(domain: "No video track", code: 1)
    }
    let reader = try AVAssetReader(asset: asset)
    let output = AVAssetReaderTrackOutput(track: track, outputSettings: [
        kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA
    ])
    output.alwaysCopiesSampleData = false
    reader.add(output)
    guard reader.startReading() else { throw NSError(domain: "Cannot decode movie", code: 2) }
    // Green is served only after XCTest finishes. A truncated movie must fail.
    let expected = control ? ["blue", "orange", "split", "orange", "blue", "orange", "green"]
                           : ["blue", "orange", "green"]
    var stage = 0
    var frames = 0
    var splitStart: Double?
    while let sample = output.copyNextSampleBuffer() {
        guard let pixel = CMSampleBufferGetImageBuffer(sample) else { continue }
        frames += 1
        if stage == expected.count { continue }
        let time = CMSampleBufferGetPresentationTimeStamp(sample).seconds
        CVPixelBufferLockBaseAddress(pixel, .readOnly)
        defer { CVPixelBufferUnlockBaseAddress(pixel, .readOnly) }
        guard let base = CVPixelBufferGetBaseAddress(pixel) else { continue }
        let row = CVPixelBufferGetHeight(pixel) * 55 / 100 * CVPixelBufferGetBytesPerRow(pixel)
        func color(_ percent: Int) -> String {
            let offset = row + 4 * (CVPixelBufferGetWidth(pixel) * percent / 100)
            let point = base.advanced(by: offset).assumingMemoryBound(to: UInt8.self)
            if Int(point[1]) - Int(max(point[0], point[2])) > 130 { return "green" }
            if Int(point[0]) - Int(point[2]) > 90 { return "blue" }
            if Int(point[2]) - Int(point[0]) > 90 { return "orange" }
            return "other"
        }
        let left = color(10), right = color(75)
        let state = left == right ? left : (left == "blue" && right == "orange" ? "split" : "other")
        if state != "split" { splitStart = nil }
        guard state == expected[stage] else { continue }
        if state == "split" {
            if splitStart == nil { splitStart = time }
            guard time - (splitStart ?? time) >= 0.35 else { continue }
        }
        print("PROBE: video \(state) at \(time)s")
        stage += 1
    }
    guard reader.status == .completed, frames > 5, stage == expected.count else {
        print("PROBE: invalid capture, frames=\(frames), matched \(stage) control stages")
        throw NSError(domain: "Incomplete visual evidence", code: 3)
    }
    print("PROBE: decoded \(frames) video frames")
}

do {
    try check(CommandLine.arguments[1], control: CommandLine.arguments[2] == "Control")
} catch {
    print("Video validation failed: \(error)")
    exit(1)
}
