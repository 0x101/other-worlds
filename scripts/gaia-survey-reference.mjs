import { independentIcrsToGalactic } from './galactic-frame-reference.mjs';

// Independent J2016.0 source-direction + Hammer-projection reference. This
// deliberately uses the precise-angle Galactic implementation rather than any
// application survey/projection import; tiny convention deltas are tolerated.
export function independentGaiaSurveyPoint(star) {
  const { l, b } = independentIcrsToGalactic(star.ra, star.dec);
  const longitude = ((l + 180) % 360 - 180) * Math.PI / 180;
  const latitude = b * Math.PI / 180;
  const cosLatitude = Math.cos(latitude);
  const denominator = Math.sqrt(1 + cosLatitude * Math.cos(longitude / 2));
  return {
    sourceId: star.source_id,
    l,
    b,
    x: 750 - 750 * cosLatitude * Math.sin(longitude / 2) / denominator,
    y: 375 - 375 * Math.sin(latitude) / denominator,
  };
}
