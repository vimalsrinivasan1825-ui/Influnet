import { createHash, randomBytes } from 'node:crypto';
import { publicOrigin } from '@/lib/site';

/**
 * Sign-in for Claude (OAuth 2.1 with PKCE), kept as small as it can be.
 *
 * One fixed public client, a short list of places a code may be sent, and tokens
 * that are random strings of our own. They are not Supabase tokens, so a leaked
 * one opens /api/mcp and nothing else: not the API, not the database.
 *
 * Addresses come from the configured origin, never from the Host header.
 */
export const CLIENT_ID = 'influnet-claude';
export const SCOPE = 'influnet.read';

export const issuer = () => publicOrigin();
export const resourceUrl = () => `${publicOrigin()}/api/mcp`;
export const metadataUrl = () => `${publicOrigin()}/.well-known/oauth-protected-resource/api/mcp`;

/** Where a code may be sent: Claude itself, or a program on the person's own computer. */
export function appForRedirect(uri: unknown): 'claude' | 'this_computer' | null {
  if (typeof uri !== 'string') return null;
  if (uri === 'https://claude.ai/api/mcp/auth_callback') return 'claude';
  // Claude Code: http://localhost:<any port>/callback (RFC 8252 loopback).
  return /^http:\/\/(localhost|127\.0\.0\.1):([1-9]\d{0,4})\/callback$/.test(uri) ? 'this_computer' : null;
}

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
export const challengeOf = (verifier: string) => createHash('sha256').update(verifier).digest('base64url');
export const newToken = (kind: 'code' | 'access' | 'refresh') => `inf_${kind}_${randomBytes(32).toString('base64url')}`;

export interface ConnectParams {
  redirect_uri: string;
  code_challenge: string;
  state: string | null;
  app: 'claude' | 'this_computer';
}

/** Checks what Claude put in the address. Shared by the screen and the server. */
export function readConnectParams(p: Record<string, unknown>): ConnectParams | { problem: string } {
  const app = appForRedirect(p.redirect_uri);
  if (!app) return { problem: 'This request did not come from Claude: it asks to send you to an address we do not know.' };
  if (p.response_type !== 'code' || p.client_id !== CLIENT_ID) return { problem: 'This connection request is not valid.' };
  if (p.code_challenge_method !== 'S256' || typeof p.code_challenge !== 'string' || !/^[\w-]{43}$/.test(p.code_challenge)) {
    return { problem: 'This connection request is missing its security check.' };
  }
  if (p.resource != null && p.resource !== resourceUrl()) return { problem: 'This connection request is for a different service.' };
  const state = p.state == null ? null : String(p.state);
  if (state && state.length > 2000) return { problem: 'This connection request is not valid.' };
  return { redirect_uri: p.redirect_uri as string, code_challenge: p.code_challenge, state, app };
}
