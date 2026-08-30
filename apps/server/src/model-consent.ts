import { createHash } from 'node:crypto';

import type { ModelProfileDetail } from '@aipowered-trpg/domain';

export function endpointDescriptor(profile: ModelProfileDetail) {
  const endpoints = [
    ...new Set(
      Object.values(profile.roles).flatMap((role) => [
        normalizeEndpoint(role.baseUrl),
        ...(role.fallback?.baseUrl ? [normalizeEndpoint(role.fallback.baseUrl)] : []),
      ]),
    ),
  ].sort();
  const endpointFingerprint = createHash('sha256').update(endpoints.join('\n')).digest('hex');
  return { endpoints, endpointFingerprint };
}

function normalizeEndpoint(value: string): string {
  const url = new URL(value);
  url.hash = '';
  url.search = '';
  url.pathname = url.pathname.replace(/\/+$/u, '') || '/';
  return url.toString().replace(/\/$/u, '');
}
