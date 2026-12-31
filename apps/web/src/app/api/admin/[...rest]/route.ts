/**
 * Every /api/admin address with no route of its own. It asks for the same sign-in
 * as the rest and then answers 404, so an address that does not exist and one that
 * belongs to the owner (lib/admin-owner.ts) look the same.
 */
export {
  adminNoRoute as GET,
  adminNoRoute as POST,
  adminNoRoute as PUT,
  adminNoRoute as PATCH,
  adminNoRoute as DELETE,
} from '@/lib/api';
