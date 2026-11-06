const SOURCE_TYPES = new Set(['PSSJ', 'WtDR', 'SoWB']);

export const LOCAL_DEV_AUTH_PATH = '/__local-dev-auth';

export const isLocalDevToken = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }

  const token = value;
  if (
    typeof token.access_token !== 'string' ||
    typeof token.refresh_token !== 'string' ||
    typeof token.expires_in !== 'number' ||
    !Number.isFinite(token.expires_in) ||
    typeof token.token_type !== 'string' ||
    typeof token.patreonUserId !== 'string' ||
    typeof token.signedUser !== 'string' ||
    typeof token.encryption_password !== 'string' ||
    !token.userInfo ||
    typeof token.userInfo !== 'object' ||
    Array.isArray(token.userInfo) ||
    typeof token.userInfo.userName !== 'string' ||
    typeof token.userInfo.supportsMe !== 'boolean' ||
    (token.userInfo.currently_entitled_tiers !== undefined && !Array.isArray(token.userInfo.currently_entitled_tiers)) ||
    !token.encryption_passwordv2 ||
    typeof token.encryption_passwordv2 !== 'object' ||
    Array.isArray(token.encryption_passwordv2)
  ) {
    return false;
  }

  return Object.entries(token.encryption_passwordv2).every(
    ([book, password]) => SOURCE_TYPES.has(book) && typeof password === 'string'
  );
};
