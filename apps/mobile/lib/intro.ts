/**
 * The opening animation, for the two things under it that care: Home's logo stays
 * hidden until the flying one lands on it, and Home's top does not start counting
 * down its first slide while nobody can see it.
 */
import { create } from 'zustand';

export const useIntro = create<{ playing: boolean }>(() => ({ playing: true }));
export const introOver = () => useIntro.setState({ playing: false });
