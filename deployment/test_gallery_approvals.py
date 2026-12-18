import importlib.util
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('admin', ROOT / 'dev-tools/gallery_tag_admin.py')
admin = importlib.util.module_from_spec(spec)
spec.loader.exec_module(admin)


class GalleryApprovalTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.gallery = self.root / 'public/assets/gallery'
        self.ledger = self.root / 'deployment/gallery-approvals.json'
        self.session = self.root / 'review.json'
        admin.GALLERY_JSON_PATH = self.gallery / 'gallery.json'
        admin.APPROVALS_PATH = self.ledger
        self.addCleanup(admin.set_review_session_path, None)
        admin.write_json_atomic(self.ledger, {'version': 1, 'baseline': {}, 'approved': {}})
        self.ids = ['abcdef01', 'abcdef02']
        self.pending = {'version': 1, 'strictTagReview': True, 'status': 'pending', 'newImageIds': self.ids}
        admin.write_json_atomic(self.session, self.pending)
        self.images = []
        for image_id in self.ids:
            image = {'id': image_id, 'tags': ['tag'], 'entryAddedAt': '2026-01-01T00:00:00Z'}
            for kind in ('full', 'thumb'):
                (self.gallery / kind).mkdir(parents=True, exist_ok=True)
                image[kind + 'Src'] = f'assets/gallery/{kind}/{image_id}.webp'
                (self.gallery / kind / f'{image_id}.webp').write_text(kind + image_id)
            self.images.append(image)
        self.save()

    def save(self):
        admin.write_gallery_payload({'images': self.images})

    def assert_pending(self):
        self.assertEqual(json.loads(self.ledger.read_text())['approved'], {})
        self.assertEqual(json.loads(self.session.read_text())['status'], 'pending')

    def test_only_explicit_strict_approval_unlocks_both_pairs(self):
        with self.assertRaises(ValueError):
            admin.approve_review_session()
        admin.set_review_session_path(self.session)
        self.images[1]['tags'] = ['!']
        self.save()
        with self.assertRaisesRegex(ValueError, 'Missing tags'):
            admin.approve_review_session()
        self.images[1]['tags'] = ['s:story']
        self.save()
        self.assert_pending()
        admin.approve_review_session()
        self.assertEqual(json.loads(self.session.read_text())['status'], 'approved')
        with self.assertRaises(ValueError):
            admin.approve_review_session()
        shutil.copytree(self.root / 'public', self.root / 'dist')
        subprocess.run(['node', '-e', "require('./scripts/gallery-release.cjs').validateGallery(...process.argv.slice(1))",
                        self.root, self.root / 'dist'], cwd=ROOT, check=True, timeout=10)

    def test_session_or_image_changes_cannot_expand_approval(self):
        admin.write_json_atomic(self.session, {**self.pending, 'strictTagReview': False})
        with self.assertRaises(ValueError):
            admin.set_review_session_path(self.session)
        admin.write_json_atomic(self.session, self.pending)
        admin.set_review_session_path(self.session)
        admin.write_json_atomic(self.session, {**self.pending, 'newImageIds': self.ids[:1]})
        with self.assertRaisesRegex(ValueError, 'session changed'):
            admin.approve_review_session()
        admin.write_json_atomic(self.session, self.pending)
        (self.gallery / 'thumb/abcdef01.webp').write_text('replacement')
        with self.assertRaisesRegex(ValueError, 'Images changed'):
            admin.approve_review_session()
        self.assert_pending()

    def test_failed_session_write_leaves_no_approval(self):
        admin.set_review_session_path(self.session)
        with patch.object(admin, 'persist_review_session', side_effect=OSError):
            with self.assertRaises(OSError):
                admin.approve_review_session()
        self.assert_pending()
