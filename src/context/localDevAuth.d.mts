import type { PatreonVerifierResponseBody } from './PatreonContext';

export const LOCAL_DEV_AUTH_PATH: string;
export function isLocalDevToken(value: unknown): value is PatreonVerifierResponseBody;
