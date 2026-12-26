// functions/_lib/video-dates.js
// Publish date per YouTube video id, used for VideoObject.uploadDate.
// YouTube does not expose this without an API key, so it is recorded here once
// per episode. A missing id is fine: the page still renders, the date is just
// left out of the structured data.
export const VIDEO_DATES = {
  'ZLnvmHjxNJo': '2026-06-25',
  'cpASOsbOliE': '2026-07-02',
  'BQ4Zl-ufJ-M': '2026-07-09',
  'JSGIh2LATUs': '2026-07-16',
  'gkBTeOFsvOE': '2026-07-23',
  'M-P3I22xLIQ': '2026-08-06',
  '7oP2KF84NlE': '2026-08-13',
  '6kwEctGPKA4': '2026-08-20',
  'Wt3z1Saqdkc': '2026-08-28',
  '-4Pcm3287KY': '2026-09-03',
  'EkAHc1So38c': '2026-09-10',
  'ddwR8FqNSqk': '2026-09-17',
};
