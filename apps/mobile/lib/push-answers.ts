/**
 * What people say when we ask for notifications, sent to the server to be counted
 * (migration 294). Asked while signing up there is no account yet, so the answer waits
 * here and goes with `sendPushAnswers()` once the profile exists. One that is lost is
 * one fewer counted, nothing else.
 */
import { Platform } from 'react-native';
import type { PushMoment } from '@influnet/core';
import { endpoints } from './api';
import { appVersion } from './build-info';
import { useSession } from './session';

export type PushAnswer = 'allowed' | 'refused' | 'not_now' | 'settings';
type Place = 'signup' | 'opening' | 'verified' | 'moment';

const waiting: { place: Place; answer: PushAnswer }[] = [];

export const placeOf = (moment: PushMoment): Place => (moment === 'opened' ? 'opening' : moment === 'verified' ? 'verified' : 'moment');

export function notePushAnswer(place: Place, answer: PushAnswer) {
  if (Platform.OS === 'web') return;
  waiting.push({ place, answer });
  if (useSession.getState().profile) sendPushAnswers();
}

export function sendPushAnswers() {
  const platform = Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : undefined;
  for (const answer of waiting.splice(0)) {
    void endpoints.recordPushAnswer({ ...answer, platform, appVersion: appVersion() ?? undefined }).catch(() => {});
  }
}
