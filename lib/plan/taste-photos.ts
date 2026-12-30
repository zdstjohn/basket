// The photo for each kind of cooking in "What do you like?", and who took it. All are CC BY 2.0, cropped and resized.
import { TASTES, type Taste } from '@/lib/domain/tastes';

/** The tile's photo, 480 by 360. */
export const tasteTile = (t: Taste): string => `/tastes/${t}.webp`;
/** The whole photo, for the left page of a laptop. */
export const tastePage = (t: Taste): string => `/tastes/${t}-page.webp`;
export const TASTE_PAGE_WIDTH = 1024;

export const PHOTO_LICENSE = { name: 'CC BY 2.0', url: 'https://creativecommons.org/licenses/by/2.0/' } as const;

const CREDIT: Record<Taste, { by: string; url: string }> = {
  italian: { by: 'Jeremy Keith', url: 'https://www.flickr.com/photos/adactio/6202962749' },
  mexican: { by: 'Ray Bouknight', url: 'https://www.flickr.com/photos/raybouk/15737968131' },
  chinese: { by: 'snowpea&bokchoi', url: 'https://www.flickr.com/photos/bokchoi-snowpea/4581525478' },
  japanese: { by: 'George Alexander Ishida Newman', url: 'https://www.flickr.com/photos/takoyaki_king/12286664704' },
  thai: { by: 'rick', url: 'https://www.flickr.com/photos/spine/1246849983' },
  indian: { by: 'Divya Kudua', url: 'https://www.flickr.com/photos/63585301@N08/8015551620' },
  greek: { by: 'Karl Baron', url: 'https://www.flickr.com/photos/kalleboo/6700233847' },
  middle_eastern: { by: 'Jeremy Keith', url: 'https://www.flickr.com/photos/adactio/8586463813' },
  korean: { by: 'gsloan', url: 'https://www.flickr.com/photos/gsloan/3705673745' },
  vietnamese: { by: 'Elsie Hui', url: 'https://www.flickr.com/photos/elsiehui/16006710871' },
  american: { by: 'Hungry Dudes', url: 'https://www.flickr.com/photos/twohungrydudes/5460240877' },
  french: { by: 'Stacy Spensley', url: 'https://www.flickr.com/photos/notahipster/4101850825' },
  spanish: { by: 'Arnold Gatilao', url: 'https://www.flickr.com/photos/arndog/1231937477' },
  cajun: { by: 'jeffreyw', url: 'https://www.flickr.com/photos/jeffreyww/4172287233' },
  southern: { by: 'Krista', url: 'https://www.flickr.com/photos/scaredykat/8320708356' },
};

export const PHOTO_CREDITS = TASTES.map((taste) => ({ taste, ...CREDIT[taste] }));
