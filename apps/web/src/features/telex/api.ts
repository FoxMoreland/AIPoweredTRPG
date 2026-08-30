import {
  TelexContactListResponseSchema,
  TelexDraftSavedResponseSchema,
  TelexMessageListResponseSchema,
  TurnAttemptAcceptedSchema,
} from '@aipowered-trpg/domain';
import { useMutation, useQuery } from '@tanstack/react-query';

import { requestJson } from '../../lib/api';

const JSON_HEADERS = { 'content-type': 'application/json' };

export const telexKeys = {
  contacts: (sessionId: string) => ['sessions', sessionId, 'telex', 'contacts'] as const,
  messages: (sessionId: string, contactId: string) =>
    ['sessions', sessionId, 'telex', 'contacts', contactId, 'messages'] as const,
};

export function useTelexContactsQuery(sessionId: string | null) {
  return useQuery({
    queryKey: telexKeys.contacts(sessionId ?? 'none'),
    enabled: Boolean(sessionId),
    queryFn: () =>
      requestJson(
        `/api/v1/sessions/${encodeURIComponent(sessionId!)}/telex/contacts`,
        TelexContactListResponseSchema,
      ),
  });
}

export function useTelexMessagesQuery(sessionId: string | null, contactId: string | null) {
  return useQuery({
    queryKey: telexKeys.messages(sessionId ?? 'none', contactId ?? 'none'),
    enabled: Boolean(sessionId && contactId),
    queryFn: () =>
      requestJson(
        `/api/v1/sessions/${encodeURIComponent(sessionId!)}/telex/contacts/${encodeURIComponent(contactId!)}/messages`,
        TelexMessageListResponseSchema,
      ),
  });
}

export interface TelexDraftInput {
  sessionId: string;
  contactId: string;
  body: string;
}

export function useSaveTelexDraftMutation() {
  return useMutation({
    mutationFn: ({ sessionId, contactId, body }: TelexDraftInput) =>
      requestJson(
        `/api/v1/sessions/${encodeURIComponent(sessionId)}/telex/contacts/${encodeURIComponent(contactId)}/draft`,
        TelexDraftSavedResponseSchema,
        { method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify({ body }) },
      ),
  });
}

export interface SendTelexMessageInput {
  sessionId: string;
  contactId: string;
  body: string;
  freedom: number;
  detail: number;
}

export function useSendTelexMessageMutation() {
  return useMutation({
    mutationFn: (input: SendTelexMessageInput) =>
      requestJson(
        `/api/v1/sessions/${encodeURIComponent(input.sessionId)}/telex/contacts/${encodeURIComponent(input.contactId)}/messages`,
        TurnAttemptAcceptedSchema,
        {
          method: 'POST',
          headers: JSON_HEADERS,
          body: JSON.stringify({
            body: input.body,
            freedom: input.freedom,
            detail: input.detail,
            idempotencyKey: crypto.randomUUID(),
          }),
        },
      ),
  });
}
