import { describe, expect, it } from 'vitest';
import { toConversationRows } from '../../../mobile/lib/conversations';

const chat = (id: string) => ({ id, created_at: 'x', updated_at: '2026-12-01T00:00:00Z', participants: [{ user_id: 'them' }], messages: [] });
const project = (conversation_id: string, title: string, status?: string) =>
  ({ type: 'project' as const, project_id: 1, title, status, conversation_id, created_at: 'x' });
const one = (projects: ReturnType<typeof project>[], proposals: { conversation_id: string; from_me: boolean; budget: number | null }[] = []) =>
  toConversationRows([chat('c')], projects, 'me', proposals)[0];

describe('which group a chat is in', () => {
  it('follows its project', () => {
    expect(one([project('c', 'A', 'active')]).group).toBe('projects');
    expect(one([project('c', 'A', 'completed')]).group).toBe('finished');
    expect(one([project('c', 'A', 'cancelled')]).group).toBe('finished');
    expect(one([]).group).toBe('requests');
  });
  it('is spoken for by the live project, else by the newest one', () => {
    expect(one([project('c', 'New', 'completed'), project('c', 'Live', 'active')])).toMatchObject({ group: 'projects', projectTitle: 'Live' });
    expect(one([project('c', 'New', 'completed'), project('c', 'Old', 'completed')]).projectTitle).toBe('New');
  });
  it('comes back when new terms follow a finished project, but not over live work', () => {
    const terms = [{ conversation_id: 'c', from_me: false, budget: 18000 }];
    expect(one([project('c', 'A', 'completed')], terms)).toMatchObject({ group: 'requests', proposal: { fromMe: false, budget: 18000 } });
    expect(one([project('c', 'A', 'active')], terms).group).toBe('projects');
  });
  it('treats a project from an older server, which sends no status, as live', () => {
    expect(one([project('c', 'A')]).group).toBe('projects');
  });
});
