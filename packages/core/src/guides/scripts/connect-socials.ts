import type { GuideScript } from '../types';

export const connectSocials: GuideScript = {
  id: 'connect-socials',
  title: 'Add your other platforms',
  blurb: 'Add YouTube and more, then verify them so brands see your full reach.',
  category: 'get-started',
  roles: ['influencer'],
  routes: ['/dashboard/profile', '/edit-profile'],
  beats: [
    { ms: 2400, screen: 'inf-profile-editor', focus: 'wide', caption: 'Open your profile editor' },
    { ms: 2200, screen: 'inf-profile-editor', focus: 'pe-connect-yt', tap: 'pe-connect-yt', caption: 'Tap Connect on YouTube' },
    { ms: 2600, screen: 'inf-profile-editor', focus: 'pe-connect-yt', type: '@priyacreates', caption: 'Enter your channel handle' },
    { ms: 2000, screen: 'inf-profile-editor', focus: 'pe-connect-yt', flag: true, caption: 'Add your Influnet link to the channel and tap Verify' },
    { ms: 2000, screen: 'inf-profile-editor', focus: 'pe-save', tap: 'pe-save', caption: 'Verified. We read your subscribers and views' },
    { ms: 2600, screen: 'inf-public-profile', focus: 'wide', caption: 'Brands see every verified platform on your profile' },
  ],
};
