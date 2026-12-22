import { personalProjects } from '@/lib/owner-resources';
import { getProject } from '@/lib/personal-project-entries';

export const GET = getProject;
export const PATCH = personalProjects.PATCH;
export const DELETE = personalProjects.DELETE;
