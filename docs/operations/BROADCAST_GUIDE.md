# Sending broadcasts to creators

Written 2026-12-30. About a 3-minute read. **On dev only.** Creators using the live app do not get any of this yet.

## Why we built it

There are not enough campaigns for every creator yet, because businesses are still being checked. Until then, broadcasts ask creators to get their profile ready.

**Page:** [dev.influnet.io/dashboard/admin/broadcasts](https://dev.influnet.io/dashboard/admin/broadcasts)

## The four posters

![All four posters in three sizes](../design/broadcast-posters/preview-sheet.jpg)

| Poster | Asks the creator to | Set "Tapping it opens" to |
|---|---|---|
| READY? | Finish their profile | Their profile |
| SHOW OFF | Add past brand work | The form to add past work |
| IT'S ME | Verify Instagram | Instagram verification |
| ONE LINK | Put their Influnet page in their bio | Copy their own link |

Send about one every 3 days. Never promise a campaign or a date.

## The three pictures

Every poster is ready in all three sizes in `docs/design/broadcast-posters/`. Each picture has its own on/off switch.

| Picture | Size | Where people see it |
|---|---|---|
| Wide | 1600 × 800 | The notification, pulled down (Android) |
| Small | 512 × 512 | The closed notification, only when the wide one is off (Android) |
| In-app poster | 1080 × 1350 | The card inside the app |

- A notification carries only one picture. When it is closed, Android shows the middle square of the wide one, so keep the important part in the middle.
- iPhone notifications show words only. The poster still appears inside the app.

## Sending one

1. Press **New broadcast**, or **Use again** on an old one. Use again fills in everything and sends a new copy.
2. Write the title and message, and pick the screen it opens.
3. Add the pictures. Check them on the iPhone and Android preview.
4. Choose who gets it: one person, test accounts, or a group of creators.
5. Press **Send now**, or **Save as draft** to keep it as a template.

## What protects people

- Large sends go in groups: 50 people every 30 minutes, unless you change it. Test accounts go first. You can pause between groups.
- Nothing promotional goes out from 9 pm to 9 am. It waits for the morning.
- One promotional push per person per day. Sending to one person or to test accounts skips this limit.
- Anyone who turned these notifications off does not get them.

## If there is no sound

Open notification settings in the app. If it says **Notification sound: Off**, tap it and turn the sound on in the phone's settings. Also check silent mode and Do Not Disturb.

## What is left

1. **You:** send READY? to yourself with all three pictures, and check it closed, pulled down and in the app.
2. **Test accounts:** send all four posters.
3. **You decide:** move it to the live app.
4. **50 to 100 creators:** wait 3 days, then see how many tapped and how many added work.
5. **All creators,** in groups, if that went well.

**One choice for you:** showing your own small picture *and* the wide one in the same Android notification needs a new version of the app, not just an update. Look at step 1 first; the closed notification may already look right.
