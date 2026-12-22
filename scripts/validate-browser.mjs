import { spawn, execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { chromium } from '@playwright/test';
import { json2satrec, propagate } from 'satellite.js';
import { Body, GeoMoon, HelioVector, Rotation_EQJ_ECL, RotateVector } from 'astronomy-engine';
import * as THREE from 'three';
import { BARNARD_SOURCE_ID, independentGaiaObserverView, independentGaiaState, independentGaiaSunView } from './gaia-motion-reference.mjs';
import { independentGalacticCentreDirection, independentGalacticCentreDisplay, independentGalacticPlaneCircle, independentIcrsToGalactic } from './galactic-frame-reference.mjs';
import { independentGaiaSurveyPoint } from './gaia-survey-reference.mjs';
import { independentDiscoveryPoint } from './discovery-footprint-reference.mjs';

const root = process.cwd();
const mode = process.argv.includes('--preview') ? 'preview' : 'development';
const evidenceDir = path.join(root, 'evidence');
const validationPort = Number(process.env.OTHER_WORLDS_VALIDATION_PORT ?? '7100');
if (!Number.isInteger(validationPort) || validationPort < 1024 || validationPort > 65535) throw new Error('Invalid validation port.');
const base = `http://127.0.0.1:${validationPort}`;
const gaia = JSON.parse(await readFile(path.join(root, 'src/data/gaia-neighbourhood.json'), 'utf8'));
const barnard = gaia.stars.find((star) => star.source_id === BARNARD_SOURCE_ID);
if (!barnard) throw new Error('Barnard’s Star is missing from browser validation data.');
const barnardAt1000 = independentGaiaState(barnard, 1000);
const surveyReference = gaia.stars.map(independentGaiaSurveyPoint);
const patternIds = gaia.observerModel.referencePattern.sourceIds;
const patternAt = (offset, observer) => patternIds.map((sourceId) => {
  const star = gaia.stars.find((item) => item.source_id === sourceId);
  if (!star) throw new Error(`Missing reference-thread source ${sourceId}.`);
  return { sourceId, ...independentGaiaObserverView(star, barnard, offset, observer) };
});
const patternBarnardAt1000 = patternAt(1000, 'barnard');
const patternBarnardAt2000 = patternAt(2000, 'barnard');
const patternSunAt2000 = patternAt(2000, 'sun');
const homeBarnardAt1000 = independentGaiaSunView(barnard, 1000);
// D037 Galactic frame references: precise-angle convention, deliberately
// independent of the application's canonical-angle module. The convention
// delta is measured (~2.3e-6° in l/b) and bounded by these tolerances.
const galacticGuideRadius = Math.max(...gaia.stars.map((star) => 5 + Math.log10(star.r_med_geo + 1) * 13)) + 2;
const galacticCentreReference = { ...independentGalacticCentreDirection(), display: independentGalacticCentreDisplay(galacticGuideRadius) };
const galacticPlaneReference = independentGalacticPlaneCircle(galacticGuideRadius, 128);
const GALACTIC_TOLERANCE_DEG = 5e-6;
const GALACTIC_TOLERANCE_POS = 1e-5;
const galacticProbeReference = independentIcrsToGalactic(patternAt(0, 'sun')[0].ra, patternAt(0, 'sun')[0].dec);
const iss = JSON.parse(await readFile(path.join(root, 'src/data/iss-expedition.json'), 'utf8'));
const moon = JSON.parse(await readFile(path.join(root, 'src/data/moon-expedition.json'), 'utf8'));
const archiveSnapshot = JSON.parse(await readFile(path.join(root, 'public/data/pscomppars.json'), 'utf8'));
const archiveRows = Array.isArray(archiveSnapshot) ? archiveSnapshot : archiveSnapshot.rows ?? archiveSnapshot.planets;
const discoveryReference = archiveRows.map(independentDiscoveryPoint);
const trappistEarthArchive = archiveRows.find((row) => row.pl_name === 'TRAPPIST-1 e');
const trappistArchive = archiveRows.find((row) => row.pl_name === 'TRAPPIST-1 b');
const incompleteHomeArchive = archiveRows.find((row) => row.pl_name === 'SPECULOOS-3 b');
if (!trappistEarthArchive || !trappistArchive || !incompleteHomeArchive || incompleteHomeArchive.sy_dist !== null) throw new Error('Browser fixtures must retain their archive contracts.');
const trappistHomeDirection = (() => {
  const ra = trappistArchive.ra * Math.PI / 180;
  const dec = trappistArchive.dec * Math.PI / 180;
  return [-Math.cos(dec) * Math.cos(ra), -Math.sin(dec), -Math.cos(dec) * Math.sin(ra)];
})();
const issSatrec = json2satrec(iss.elements);
const issVectorAt = (epoch) => {
  const result = propagate(issSatrec, new Date(epoch));
  if (!result) throw new Error(`ISS browser reference propagation failed at ${epoch}.`);
  return [result.position.x, result.position.y, result.position.z];
};
const moonVectorAt = (epoch) => {
  const eqj = GeoMoon(new Date(epoch));
  const ecliptic = RotateVector(Rotation_EQJ_ECL(), eqj);
  return { eqj: [eqj.x, eqj.y, eqj.z], ecliptic: [ecliptic.x, ecliptic.y, ecliptic.z] };
};
const projectionCamera = new THREE.PerspectiveCamera(46, 1440 / 960, 0.1, 500);
projectionCamera.position.set(0, 7, 44);
projectionCamera.lookAt(0, 0, 0);
projectionCamera.updateMatrixWorld();
const gaiaClickTarget = gaia.stars.map((star) => {
  const ra = star.ra * Math.PI / 180;
  const dec = star.dec * Math.PI / 180;
  const radius = 5 + Math.log10(star.r_med_geo + 1) * 13;
  const point = new THREE.Vector3(radius * Math.cos(dec) * Math.cos(ra), radius * Math.sin(dec), radius * Math.cos(dec) * Math.sin(ra)).project(projectionCamera);
  return { sourceId: star.source_id, x: (point.x + 1) * 720, y: (1 - point.y) * 480, z: point.z };
}).find((point) => point.x > 800 && point.x < 1320 && point.y > 160 && point.y < 680 && point.z > -1 && point.z < 1);
if (!gaiaClickTarget) throw new Error('No unobscured Gaia source could be projected for browser picking.');
const checks = [];
const consoleErrors = [];
const pageErrors = [];
const failedResponses = [];
const performance = {};
let server;
let browser;

function check(name, pass, details = null) {
  checks.push({ name, pass: Boolean(pass), details });
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${details ? ` — ${JSON.stringify(details)}` : ''}`);
}

function watch(page, label) {
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    if (label === 'no-webgl' && message.text() === 'THREE.WebGLRenderer: Error creating WebGL context.') return;
    consoleErrors.push({ page: label, text: message.text() });
  });
  page.on('pageerror', (error) => pageErrors.push({ page: label, text: error.message }));
  page.on('response', (response) => { if (response.status() >= 400) failedResponses.push({ page: label, status: response.status(), url: response.url() }); });
}

const catalogueFiles = ['pscomppars.json', 'provenance.json', 'pscomppars-traceability.json', 'traceability-provenance.json'];

function observeCatalogueRequests(page) {
  const counts = Object.fromEntries(catalogueFiles.map((file) => [file, 0]));
  page.on('request', (request) => {
    const pathname = new URL(request.url()).pathname;
    const file = catalogueFiles.find((name) => pathname.endsWith(`/data/${name}`));
    if (file) counts[file] += 1;
  });
  return () => ({ ...counts });
}

function catalogueRequestTotal(counts) {
  return Object.values(counts).reduce((sum, count) => sum + count, 0);
}

async function ready(page, view) {
  await page.waitForFunction((expected) => window.__OTHER_WORLDS__?.ready && window.__OTHER_WORLDS__?.view === expected, view, { timeout: 30_000 });
  await page.waitForTimeout(2100);
}

async function shot(page, name) {
  const transientBoundaryCue = name.endsWith('boundary-cue') || name === 'desktop-neighbourhood-return-cue';
  if (transientBoundaryCue) {
    // Boundary intent has a deliberate idle decay. Do not use the ordinary
    // settling delay: capture and assert the live, computed cue while gathering.
    const visible = await page.locator('.scene-boundary-cue').evaluate((cue) => {
      const rect = cue.getBoundingClientRect();
      return !cue.hidden && getComputedStyle(cue).display !== 'none' && rect.width > 0 && rect.height > 0;
    });
    if (!visible) throw new Error(`Transient boundary cue is not visibly rendered for ${name}.`);
  } else {
    await page.waitForTimeout(450);
  }
  await page.screenshot({ path: path.join(evidenceDir, `${name}.png`), fullPage: true, animations: 'disabled' });
}

async function noOverflow(page, label) {
  const dimensions = await page.evaluate(() => ({ width: window.innerWidth, scrollWidth: document.documentElement.scrollWidth, height: window.innerHeight, scrollHeight: document.documentElement.scrollHeight }));
  check(`${label}: no page overflow`, dimensions.scrollWidth <= dimensions.width && dimensions.scrollHeight <= dimensions.height, dimensions);
}

async function exerciseConstellationsStory(page, label, { staticMode = false, mobile = false, capturePrefix = null } = {}) {
  const activate = (locator) => mobile ? locator.tap() : locator.click();
  const wait = async (view) => {
    if (staticMode) await page.waitForFunction((expected) => document.querySelector('.app')?.dataset.view === expected && !document.querySelector('.loading-state'), view);
    else await ready(page, view);
  };
  const capture = async (name) => { if (capturePrefix) await shot(page, `${capturePrefix}-${name}`); };
  const scene = () => page.evaluate((isStatic) => {
    if (isStatic) {
      const svg = document.querySelector('.static-neighbourhood svg');
      return {
        sources: document.querySelectorAll('.static-neighbourhood .gaia-star').length,
        nasa: document.querySelectorAll('.static-neighbourhood .nasa-exoplanet-host').length,
        thread: document.querySelector('.static-neighbourhood .gaia-reference-thread')?.getAttribute('data-thread-display') ?? null,
        observer: svg?.getAttribute('data-gaia-observer'),
        frame: Boolean(document.querySelector('.static-neighbourhood .galactic-plane-guide')),
        sameScene: window.__storyScene === svg,
        camera: null,
      };
    }
    const data = document.querySelector('.scene-canvas')?.dataset;
    return {
      sources: Number(data?.gaiaCatalogueCount),
      nasa: data?.nasaHostNames ? JSON.parse(data.nasaHostNames).length : 0,
      thread: data?.gaiaReferenceThread ?? null,
      observer: data?.gaiaObserver,
      frame: data?.galacticFrame === 'on',
      sameScene: window.__storyScene === document.querySelector('.scene-canvas canvas'),
      camera: { ...window.__OTHER_WORLDS__?.camera },
    };
  }, staticMode);
  const rememberScene = () => page.evaluate((isStatic) => {
    window.__storyScene = isStatic ? document.querySelector('.static-neighbourhood svg') : document.querySelector('.scene-canvas canvas');
  }, staticMode);

  await wait('atlas');
  await activate(page.getByRole('button', { name: 'Follow a curated journey' }));
  await page.getByRole('dialog').waitFor();
  check(`${label}: five authored stories join—not replace—the three catalogue journeys`, await page.locator('.authored-story').count() === 5 && await page.locator('.journey-list article').count() === 3 && await page.locator('.journey-list article').first().locator('.journey-stops button').count() === 7);
  await activate(page.getByRole('button', { name: 'Begin the three-moment story' }));
  await wait('neighbourhood');
  await rememberScene();
  const opening = await scene();
  check(`${label}: story begins at J2016.0 from the Sun on the persistent neighbourhood`, new URL(page.url()).search === '?view=neighbourhood&story=end-of-constellations&storyStep=1' && opening.sources === 384 && opening.nasa === 96 && opening.observer === 'sun' && !opening.frame && opening.sameScene && await page.locator('.app').getAttribute('data-story') === 'end-of-constellations' && await page.locator('.neighbourhood-copy > p').textContent().then((text) => text?.includes('only the connecting lines are imagined')));
  check(`${label}: story retains the method, source inspection, time controls, and route disclosures`, await page.getByText('Catalogue & distance method', { exact: true }).isVisible() && await page.locator('.gaia-time').isVisible() && await page.locator('.expedition-disclosure').isVisible() && await page.getByRole('button', { name: /Play/ }).count() === 0);
  await capture('sun');

  await activate(page.getByRole('button', { name: 'Next 1,000 years' }));
  await page.waitForFunction(() => new URL(location.href).searchParams.get('gaiaTime') === '1000');
  await activate(page.getByRole('button', { name: 'Show the Galactic frame guides' }));
  await page.waitForFunction(() => new URL(location.href).searchParams.get('galacticFrame') === '1');
  const beforeShift = await scene();
  await activate(page.getByRole('button', { name: 'Shift to Barnard’s Star' }));
  await wait('neighbourhood');
  await page.waitForFunction(() => document.querySelector('.app')?.dataset.storyStep === '2');
  const shifted = await scene();
  check(`${label}: moment two derives Barnard geometry without replacing scene, camera, time, or frame`, new URL(page.url()).search === '?view=neighbourhood&story=end-of-constellations&storyStep=2&gaiaTime=1000&gaiaObserver=barnard&galacticFrame=1' && shifted.sources === 383 && shifted.nasa === 0 && shifted.observer === 'barnard' && shifted.frame && shifted.thread !== beforeShift.thread && shifted.sameScene && (staticMode || Object.keys(beforeShift.camera).every((key) => Math.abs(shifted.camera[key] - beforeShift.camera[key]) < 0.000001)) && await page.locator('.neighbourhood-copy > p').textContent().then((text) => text?.includes('vector is subtracted')));
  await noOverflow(page, `${label} story Barnard`);
  if (mobile) {
    const geometry = await page.evaluate(() => {
      const box = (selector) => {
        const rect = document.querySelector(selector).getBoundingClientRect();
        return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, width: rect.width, height: rect.height };
      };
      return {
        narrative: box('.neighbourhood-copy'),
        method: box('.neighbourhood-copy .gaia-method'),
        time: box('.gaia-time'),
        disclosure: box('.expedition-disclosure'),
        controls: [...document.querySelectorAll('.story-controls button')].map((element) => {
          const rect = element.getBoundingClientRect();
          return { label: element.textContent, width: rect.width, height: rect.height, left: rect.left, right: rect.right };
        }),
        width: innerWidth,
      };
    });
    check(`${label}: every story control is a bounded 44px touch target clear of time and disclosure`, geometry.narrative.bottom <= geometry.time.top + 1 && geometry.method.bottom <= geometry.time.top + 1 && geometry.time.bottom <= geometry.disclosure.top + 1 && geometry.controls.length === 6 && geometry.controls.every((control) => control.width >= 44 && control.height >= 44 && control.left >= 0 && control.right <= geometry.width), geometry);
  } else {
    const geometry = await page.evaluate(() => {
      const box = (selector) => {
        const rect = document.querySelector(selector).getBoundingClientRect();
        return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right };
      };
      const method = box('.neighbourhood-copy .gaia-method');
      const context = box('.scene-context');
      const disclosure = box('.expedition-disclosure');
      const overlaps = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
      return { method, context, disclosure, clearsContext: !overlaps(method, context), clearsDisclosure: !overlaps(method, disclosure) };
    });
    check(`${label}: story method stays clear of the route context and disclosure`, geometry.clearsContext && geometry.clearsDisclosure, geometry);
  }
  await capture('barnard');
  if (label.includes('reduced-motion')) check(`${label}: story has no CSS animation or timed playback`, await page.locator('.story-controls').evaluate((element) => getComputedStyle(element).animationName === 'none') && await page.locator('.journey-wipe').evaluate((element) => getComputedStyle(element).display === 'none') && await page.getByRole('button', { name: /Play/ }).count() === 0);

  const shareTrigger = page.getByRole('button', { name: 'Share this moment' });
  await activate(shareTrigger);
  await page.getByRole('dialog', { name: 'Share this perspective.' }).waitFor();
  // Bounding rectangles include intro-arrive's transient .98 scale; measure
  // actual touch targets only after the dialog's entrance transform settles.
  await page.locator('.story-share-dialog').evaluate(async (dialog) => {
    await Promise.all(dialog.getAnimations().map((animation) => animation.finished));
  });
  const shareInput = page.locator('#story-exact-link');
  const sharedUrl = await shareInput.inputValue();
  check(`${label}: Share preserves the exact moment URL without adding a template or changing scene`, sharedUrl === page.url() && !sharedUrl.includes('share=') && (await scene()).sameScene && await page.locator('.story-share-preview').textContent().then((text) => text?.includes('Derived observer')));
  await page.keyboard.press('Shift+Tab');
  check(`${label}: story Share contains reverse keyboard focus`, await page.evaluate(() => document.querySelector('.story-share-dialog')?.contains(document.activeElement) && document.activeElement?.textContent?.includes('Copy exact story link')));
  await page.keyboard.press('Tab');
  check(`${label}: story Share wraps forward focus to its close control`, await page.locator('.story-share-dialog').getByRole('button', { name: 'Close story sharing' }).evaluate((element) => document.activeElement === element));
  if (mobile) {
    check(`${label}: mobile Share keeps its link and copy action tappable`, await shareInput.evaluate((element) => element.getBoundingClientRect().height >= 44) && await page.getByRole('button', { name: 'Copy exact story link' }).evaluate((element) => element.getBoundingClientRect().height >= 44));
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('Clipboard blocked for story validation')) } }));
    await activate(page.getByRole('button', { name: 'Copy exact story link' }));
    check(`${label}: blocked clipboard selects the exact story link for manual recovery`, await shareInput.evaluate((element) => document.activeElement === element && element.selectionStart === 0 && element.selectionEnd === element.value.length));
  } else if (label === 'desktop') {
    await page.getByRole('button', { name: 'Copy exact story link' }).click();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    check(`${label}: copied story link is the exact reopen URL`, copied === sharedUrl && copied.includes('storyStep=2') && copied.includes('gaiaObserver=barnard') && copied.includes('gaiaTime=1000') && copied.includes('galacticFrame=1'));
  }
  await noOverflow(page, `${label} story Share`);
  await capture('share');
  await page.keyboard.press('Escape');
  check(`${label}: Escape closes story Share and restores its trigger`, await page.getByRole('dialog').count() === 0 && await shareTrigger.evaluate((element) => document.activeElement === element));

  await page.goto(sharedUrl, { waitUntil: 'networkidle' });
  await wait('neighbourhood');
  await rememberScene();
  const reopened = await scene();
  check(`${label}: exact reopen restores moment two, observer, time, frame, and 383 sources`, page.url() === sharedUrl && reopened.sources === 383 && reopened.nasa === 0 && reopened.observer === 'barnard' && reopened.frame && await page.locator('.story-controls').getAttribute('data-story-step') === '2' && await page.locator('.gaia-time output').textContent() === 'J2016.0 + 1,000 Julian years · TCB');
  const reopenedCamera = reopened.camera;
  await activate(page.getByRole('button', { name: 'Moment 3: Home again' }));
  await wait('neighbourhood');
  const home = await scene();
  check(`${label}: direct moment navigation restores the Sun, 384 sources, NASA hosts, and the original thread`, new URL(page.url()).search === '?view=neighbourhood&story=end-of-constellations&storyStep=3&gaiaTime=1000&galacticFrame=1' && home.sources === 384 && home.nasa === 96 && home.observer === 'sun' && home.thread === beforeShift.thread && home.sameScene && (staticMode || Object.keys(reopenedCamera).every((key) => Math.abs(home.camera[key] - reopenedCamera[key]) < 0.000001)));
  await capture('home');
  await activate(page.getByRole('button', { name: 'Previous moment' }));
  await page.waitForFunction(() => document.querySelector('.app')?.dataset.storyStep === '2');
  check(`${label}: Previous returns to the canonical Barnard moment`, (await scene()).observer === 'barnard' && new URL(page.url()).searchParams.get('gaiaObserver') === 'barnard');
  await activate(page.getByRole('button', { name: 'Moment 1: From the Sun' }));
  await page.waitForFunction(() => document.querySelector('.app')?.dataset.storyStep === '1');
  check(`${label}: direct opening-moment navigation corrects the observer`, (await scene()).observer === 'sun' && !page.url().includes('gaiaObserver='));
  await activate(page.getByRole('button', { name: 'Moment 3: Home again' }));
  await page.waitForFunction(() => document.querySelector('.app')?.dataset.storyStep === '3');
  await activate(page.getByRole('button', { name: 'Return to Earth', exact: true }));
  await wait('earth');
  check(`${label}: final action returns to Earth and clears story state`, !page.url().includes('story=') && await page.locator('.app').getAttribute('data-story') === null && await page.getByRole('button', { name: 'Leave Earth' }).isVisible());

  await page.goto(sharedUrl, { waitUntil: 'networkidle' });
  await wait('neighbourhood');
  await activate(page.getByRole('button', { name: 'Return to the Sun observer' }));
  await page.waitForFunction(() => document.querySelector('.scene-canvas, .static-neighbourhood svg') && !document.querySelector('.app')?.dataset.story);
  check(`${label}: manual observer change leaves the story without losing selected time or frame`, !page.url().includes('story=') && !page.url().includes('gaiaObserver=') && page.url().includes('gaiaTime=1000') && page.url().includes('galacticFrame=1') && (await scene()).observer === 'sun');
  await page.goto(sharedUrl, { waitUntil: 'networkidle' });
  await wait('neighbourhood');
  await activate(page.getByRole('button', { name: 'Leave the story' }));
  check(`${label}: Leave story keeps the same Barnard neighbourhood and selected state`, !page.url().includes('story=') && page.url().includes('gaiaObserver=barnard') && page.url().includes('gaiaTime=1000') && page.url().includes('galacticFrame=1') && (await scene()).observer === 'barnard' && await page.getByRole('button', { name: 'Plot course for TRAPPIST-1' }).isVisible());

  await page.goto(`${base}/?view=neighbourhood&story=end-of-constellations&storyStep=1`, { waitUntil: 'networkidle' });
  await wait('neighbourhood');
  await activate(page.getByText('Catalogue & distance method', { exact: true }));
  await page.getByLabel('Visit a NASA host').selectOption('TRAPPIST-1');
  await wait('system');
  check(`${label}: place navigation leaves the story and reaches the real seven-world system`, !page.url().includes('story=') && page.url().includes('planet=TRAPPIST-1+b') && await page.locator('.sibling-rail button').count() === 7 && await page.locator('.app').getAttribute('data-story') === null);
  await page.goto(`${base}/?view=atlas`, { waitUntil: 'networkidle' });
  await wait('atlas');
}

async function exerciseMovingSkyStory(page, label, { staticMode = false, mobile = false, capturePrefix = null } = {}) {
  const activate = (locator) => mobile ? locator.tap() : locator.click();
  const wait = async (view) => {
    if (staticMode) await page.waitForFunction((expected) => document.querySelector('.app')?.dataset.view === expected && !document.querySelector('.loading-state'), view);
    else await ready(page, view);
  };
  const capture = async (name) => { if (capturePrefix) await shot(page, `${capturePrefix}-${name}`); };
  const rememberScene = () => page.evaluate((isStatic) => {
    window.__movingSkyScene = isStatic ? document.querySelector('.static-neighbourhood svg') : document.querySelector('.scene-canvas canvas');
  }, staticMode);
  const scene = () => page.evaluate(({ isStatic, sourceId }) => {
    if (isStatic) {
      const svg = document.querySelector('.static-neighbourhood svg');
      const star = svg?.querySelector(`.gaia-star[data-gaia-source="${sourceId}"]`);
      return {
        year: Number(document.querySelector('.scene-canvas')?.dataset.gaiaYearOffset ?? new URL(location.href).searchParams.get('gaiaTime') ?? 0),
        sources: svg?.querySelectorAll('.gaia-star').length ?? 0,
        nasa: svg?.querySelectorAll('.nasa-exoplanet-host').length ?? 0,
        nasaGeometry: [...(svg?.querySelectorAll('.nasa-exoplanet-host') ?? [])].map((element) => `${element.getAttribute('cx')},${element.getAttribute('cy')}`).join('|'),
        observer: svg?.getAttribute('data-gaia-observer'),
        frame: Boolean(svg?.querySelector('.galactic-plane-guide')),
        ra: Number(star?.getAttribute('data-ra-deg')),
        dec: Number(star?.getAttribute('data-dec-deg')),
        display: star?.getAttribute('data-display-position')?.split(',').map(Number) ?? [],
        thread: svg?.querySelector('.gaia-reference-thread')?.getAttribute('data-thread-display') ?? null,
        sameScene: window.__movingSkyScene === svg,
        camera: null,
      };
    }
    const data = document.querySelector('.scene-canvas')?.dataset;
    return {
      year: Number(data?.gaiaYearOffset),
      sources: Number(data?.gaiaCatalogueCount),
      nasa: data?.nasaHostNames ? JSON.parse(data.nasaHostNames).length : 0,
      nasaGeometry: data?.nasaHostPositions ?? '',
      observer: data?.gaiaObserver,
      frame: data?.galacticFrame === 'on',
      ra: Number(data?.gaiaBarnardRaDeg),
      dec: Number(data?.gaiaBarnardDecDeg),
      display: data?.gaiaBarnardDisplay?.split(',').map(Number) ?? [],
      thread: data?.gaiaReferenceThread ?? null,
      sameScene: window.__movingSkyScene === document.querySelector('.scene-canvas canvas'),
      camera: { ...window.__OTHER_WORLDS__?.camera },
    };
  }, { isStatic: staticMode, sourceId: BARNARD_SOURCE_ID });
  const matchesIndependent = (actual, offset) => {
    const expected = independentGaiaState(barnard, offset);
    const tolerance = staticMode ? 1e-10 : 0.000002;
    return Math.abs(actual.ra - expected.ra) < 1e-10 && Math.abs(actual.dec - expected.dec) < 1e-10 && actual.display.length === 3 && actual.display.every((value, index) => Math.abs(value - expected.displayPosition[index]) < tolerance) && Math.abs(Math.hypot(...actual.display) - expected.displayRadius) < tolerance;
  };
  const sameCamera = (before, after) => staticMode || Object.keys(before.camera).every((key) => Math.abs(after.camera[key] - before.camera[key]) < 0.000001);
  const timeText = (offset) => offset === 0 ? 'J2016.0 · reference epoch · TCB' : `J2016.0 ${offset > 0 ? '+' : '−'} ${Math.abs(offset).toLocaleString('en-US')} Julian years · TCB`;
  const waitMoment = async (step, offset) => {
    await wait('neighbourhood');
    await page.waitForFunction(({ step, offset, text, isStatic }) => document.querySelector('.app')?.dataset.storyStep === String(step) && document.querySelector('.gaia-time output')?.textContent === text && (isStatic || document.querySelector('.scene-canvas')?.dataset.gaiaYearOffset === String(offset)), { step, offset, text: timeText(offset), isStatic: staticMode });
  };
  const geometryCheck = async (step) => {
    const geometry = await page.evaluate(() => {
      const box = (selector) => {
        const rect = document.querySelector(selector).getBoundingClientRect();
        return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, width: rect.width, height: rect.height };
      };
      const overlaps = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
      return {
        narrative: box('.neighbourhood-copy'),
        method: box('.neighbourhood-copy .gaia-method'),
        time: box('.gaia-time'),
        disclosure: box('.expedition-disclosure'),
        context: box('.scene-context'),
        controls: [...document.querySelectorAll('.story-controls button')].map((element) => {
          const rect = element.getBoundingClientRect();
          return { label: element.getAttribute('aria-label') ?? element.textContent, top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, width: rect.width, height: rect.height };
        }),
        overlapsContext: overlaps(box('.neighbourhood-copy .gaia-method'), box('.scene-context')),
        overlapsDisclosure: overlaps(box('.neighbourhood-copy .gaia-method'), box('.expedition-disclosure')),
        width: innerWidth,
      };
    });
    const targets = geometry.controls.length === (step === 1 ? 5 : 6) && geometry.controls.every((control) => control.width >= 44 && control.height >= 44 && control.left >= 0 && control.right <= geometry.width);
    const composition = mobile
      ? geometry.narrative.bottom <= geometry.time.top + 1 && geometry.method.bottom <= geometry.time.top + 1 && geometry.time.bottom <= geometry.disclosure.top + 1
      : !geometry.overlapsContext && !geometry.overlapsDisclosure;
    check(`${label}: Moving Sky moment ${step} keeps 44px controls clear of scientific instruments`, targets && composition, geometry);
  };

  await wait('atlas');
  await activate(page.getByRole('button', { name: 'Follow a curated journey' }));
  await page.getByRole('dialog').waitFor();
  check(`${label}: five authored stories join—not replace—the three catalogue journeys`, await page.locator('.authored-story').count() === 5 && await page.locator('.journey-list article').count() === 3 && await page.locator('.journey-list article').first().locator('.journey-stops button').count() === 7);
  await activate(page.getByRole('button', { name: 'Begin the three-moment time journey' }));
  await waitMoment(1, -10000);
  await rememberScene();
  const past = await scene();
  check(`${label}: Moving Sky opens 10,000 years before J2016.0 on the persistent Sun-centred scene`, new URL(page.url()).search === '?view=neighbourhood&story=the-moving-sky&storyStep=1&gaiaTime=-10000' && past.year === -10000 && past.sources === 384 && past.nasa === 96 && past.observer === 'sun' && !past.frame && past.sameScene && await page.locator('.neighbourhood-copy > p').textContent().then((text) => text?.includes('zero radial velocity by assumption') && text?.includes('not a reconstructed ancient sky')));
  check(`${label}: deep-past Barnard geometry matches independent math and its fixed reference display radius`, matchesIndependent(past, -10000));
  await noOverflow(page, `${label} Moving Sky deep past`);
  await geometryCheck(1);
  await capture('past');
  await activate(page.getByRole('button', { name: 'Show the Galactic frame guides' }));

  await activate(page.getByRole('button', { name: 'Return to the reference epoch' }));
  await waitMoment(2, 0);
  const reference = await scene();
  check(`${label}: reference moment restores J2016.0 without replacing scene, camera, NASA geometry, or frame`, new URL(page.url()).search === '?view=neighbourhood&story=the-moving-sky&storyStep=2&galacticFrame=1' && reference.year === 0 && reference.sources === 384 && reference.nasa === 96 && reference.observer === 'sun' && reference.frame && reference.sameScene && reference.nasaGeometry === past.nasaGeometry && reference.thread !== past.thread && sameCamera(past, reference) && await page.locator('.neighbourhood-copy > p').textContent().then((text) => text?.includes('not today’s live sky') && text?.includes('independent overlay')));
  check(`${label}: reference Barnard geometry matches independent J2016.0 values and fixed display radius`, matchesIndependent(reference, 0));
  await noOverflow(page, `${label} Moving Sky reference`);
  await geometryCheck(2);
  await capture('reference');

  await activate(page.getByRole('button', { name: 'Travel 10,000 years forward' }));
  await waitMoment(3, 10000);
  const future = await scene();
  check(`${label}: future moment derives +10,000-year directions with the same scene, camera, sources, and frame`, new URL(page.url()).search === '?view=neighbourhood&story=the-moving-sky&storyStep=3&gaiaTime=10000&galacticFrame=1' && future.year === 10000 && future.sources === 384 && future.nasa === 96 && future.observer === 'sun' && future.frame && future.sameScene && future.nasaGeometry === past.nasaGeometry && future.thread !== reference.thread && sameCamera(reference, future) && await page.locator('.neighbourhood-copy > p').textContent().then((text) => text?.includes('no selected-time distance interval') && text?.includes('not an observed future sky')));
  check(`${label}: future Barnard geometry matches independent math and its unchanged reference display radius`, matchesIndependent(future, 10000) && Math.abs(Math.hypot(...future.display) - Math.hypot(...past.display)) < (staticMode ? 1e-10 : 0.000002));
  await noOverflow(page, `${label} Moving Sky future`);
  await geometryCheck(3);
  if (staticMode) check(`${label}: equivalent SVG still reconstruction retains every source and exact derived geometry`, future.sameScene && await page.locator('.static-neighbourhood svg').isVisible() && matchesIndependent(future, 10000));
  if (label.includes('reduced-motion')) check(`${label}: Moving Sky has explicit moments without animation or timed playback`, await page.locator('.story-controls').evaluate((element) => getComputedStyle(element).animationName === 'none') && await page.locator('.journey-wipe').evaluate((element) => getComputedStyle(element).display === 'none') && await page.getByRole('button', { name: /Play/ }).count() === 0);
  await capture('future');

  await activate(page.getByRole('button', { name: 'Previous moment' }));
  await waitMoment(2, 0);
  check(`${label}: Previous restores the exact reference epoch`, (await scene()).year === 0 && !page.url().includes('gaiaTime=') && page.url().includes('galacticFrame=1'));
  await activate(page.getByRole('button', { name: 'Moment 3: 10,000 years ahead' }));
  await waitMoment(3, 10000);
  check(`${label}: direct moment navigation restores the exact future epoch`, (await scene()).year === 10000 && page.url().includes('gaiaTime=10000'));

  const shareTrigger = page.getByRole('button', { name: 'Share this moment' });
  await activate(shareTrigger);
  await page.getByRole('dialog', { name: 'Share this perspective.' }).waitFor();
  await page.locator('.story-share-dialog').evaluate(async (dialog) => { await Promise.all(dialog.getAnimations().map((animation) => animation.finished)); });
  const shareInput = page.locator('#story-exact-link');
  const sharedUrl = await shareInput.inputValue();
  check(`${label}: Moving Sky Share preserves exact future time, frame, and continuous scene`, sharedUrl === page.url() && sharedUrl.includes('storyStep=3') && sharedUrl.includes('gaiaTime=10000') && sharedUrl.includes('galacticFrame=1') && !sharedUrl.includes('share=') && (await scene()).sameScene && await page.locator('.story-share-preview').textContent().then((text) => text?.includes('not an observed future sky')));
  await page.keyboard.press('Shift+Tab');
  check(`${label}: Moving Sky Share contains reverse keyboard focus`, await page.evaluate(() => document.querySelector('.story-share-dialog')?.contains(document.activeElement) && document.activeElement?.textContent?.includes('Copy exact story link')));
  await page.keyboard.press('Tab');
  check(`${label}: Moving Sky Share wraps forward focus to close`, await page.locator('.story-share-dialog').getByRole('button', { name: 'Close story sharing' }).evaluate((element) => document.activeElement === element));
  if (mobile) {
    check(`${label}: mobile Moving Sky Share keeps link and copy action tappable`, await shareInput.evaluate((element) => element.getBoundingClientRect().height >= 44) && await page.getByRole('button', { name: 'Copy exact story link' }).evaluate((element) => element.getBoundingClientRect().height >= 44));
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('Clipboard blocked for Moving Sky validation')) } }));
    await activate(page.getByRole('button', { name: 'Copy exact story link' }));
    check(`${label}: blocked clipboard selects the exact Moving Sky link for manual recovery`, await shareInput.evaluate((element) => document.activeElement === element && element.selectionStart === 0 && element.selectionEnd === element.value.length));
  } else if (label === 'desktop') {
    await page.getByRole('button', { name: 'Copy exact story link' }).click();
    check(`${label}: copied Moving Sky link is the exact reopen URL`, await page.evaluate(() => navigator.clipboard.readText()) === sharedUrl);
  }
  await noOverflow(page, `${label} Moving Sky Share`);
  await capture('share');
  await page.keyboard.press('Escape');
  check(`${label}: Escape closes Moving Sky Share and restores its trigger`, await page.getByRole('dialog').count() === 0 && await shareTrigger.evaluate((element) => document.activeElement === element));

  await page.goto(sharedUrl, { waitUntil: 'networkidle' });
  await waitMoment(3, 10000);
  await rememberScene();
  check(`${label}: exact reopen restores future geometry, frame, and all retained sources`, page.url() === sharedUrl && matchesIndependent(await scene(), 10000) && (await scene()).sources === 384 && (await scene()).nasa === 96 && (await scene()).frame);
  await activate(page.getByRole('button', { name: 'Previous 1,000 years' }));
  await page.waitForFunction(() => new URL(location.href).searchParams.get('gaiaTime') === '9000' && !document.querySelector('.app')?.dataset.story);
  check(`${label}: manual time change exits to ordinary exploration without losing the selected sky`, !page.url().includes('story=') && page.url().includes('gaiaTime=9000') && page.url().includes('galacticFrame=1') && (await scene()).year === 9000 && (await scene()).sameScene && await page.getByRole('button', { name: 'Plot course for TRAPPIST-1' }).isVisible());
  await page.goBack({ waitUntil: 'networkidle' });
  await waitMoment(3, 10000);
  check(`${label}: browser Back restores the authored future moment after manual-time exit`, page.url() === sharedUrl && matchesIndependent(await scene(), 10000) && (await scene()).sameScene);
  await page.goForward({ waitUntil: 'networkidle' });
  await page.waitForFunction(() => new URL(location.href).searchParams.get('gaiaTime') === '9000' && !document.querySelector('.app')?.dataset.story);
  check(`${label}: browser Forward restores the ordinary custom-time neighbourhood`, !page.url().includes('story=') && page.url().includes('gaiaTime=9000') && page.url().includes('galacticFrame=1') && (await scene()).year === 9000 && (await scene()).sameScene);

  await page.goto(sharedUrl, { waitUntil: 'networkidle' });
  await waitMoment(3, 10000);
  await activate(page.getByRole('button', { name: 'Leave the story' }));
  check(`${label}: Leave story retains the ordinary future neighbourhood and scientific context`, !page.url().includes('story=') && page.url().includes('gaiaTime=10000') && page.url().includes('galacticFrame=1') && (await scene()).year === 10000 && await page.getByRole('button', { name: 'Plot course for TRAPPIST-1' }).isVisible());

  await page.goto(sharedUrl, { waitUntil: 'networkidle' });
  await waitMoment(3, 10000);
  await activate(page.getByRole('button', { name: 'Observe from Barnard’s Star' }));
  await wait('neighbourhood');
  check(`${label}: ordinary observer navigation exits Moving Sky without contradictory authored state`, !page.url().includes('story=') && page.url().includes('gaiaTime=10000') && page.url().includes('gaiaObserver=barnard') && (await scene()).observer === 'barnard' && (await scene()).sources === 383 && (await scene()).nasa === 0);

  await page.goto(sharedUrl, { waitUntil: 'networkidle' });
  await waitMoment(3, 10000);
  await activate(page.getByRole('button', { name: 'Return to Earth', exact: true }));
  await wait('earth');
  check(`${label}: final Moving Sky action returns home and clears story state`, !page.url().includes('story=') && await page.locator('.app').getAttribute('data-story') === null && await page.getByRole('button', { name: 'Leave Earth' }).isVisible());

  await page.goto(`${base}/?view=neighbourhood&story=the-moving-sky&storyStep=1&gaiaTime=0&gaiaObserver=barnard`, { waitUntil: 'networkidle' });
  await waitMoment(1, -10000);
  check(`${label}: contradictory time and observer fail to override the canonical authored moment`, matchesIndependent(await scene(), -10000) && (await scene()).observer === 'sun' && new URL(page.url()).searchParams.get('gaiaTime') === '-10000' && !page.url().includes('gaiaObserver='));
  await page.goto(`${base}/?view=solar&story=the-moving-sky&storyStep=2`, { waitUntil: 'networkidle' });
  await wait('solar');
  check(`${label}: misplaced Moving Sky state fails closed to the ordinary Solar System`, await page.locator('.app').getAttribute('data-story') === null && await page.getByRole('button', { name: 'Travel to nearby suns' }).isVisible());
  await page.goto(`${base}/?view=atlas`, { waitUntil: 'networkidle' });
  await wait('atlas');
}

async function exerciseLookingBackStory(page, label, { staticMode = false, mobile = false, capturePrefix = null } = {}) {
  const activate = (locator) => mobile ? locator.tap() : locator.click();
  const wait = async (view) => {
    if (staticMode) await page.waitForFunction((expected) => document.querySelector('.app')?.dataset.view === expected && !document.querySelector('.loading-state'), view);
    else await ready(page, view);
  };
  const capture = async (name) => { if (capturePrefix) await shot(page, `${capturePrefix}-${name}`); };
  const rememberCanvas = () => page.evaluate(() => { window.__lookingBackCanvas = document.querySelector('.scene-canvas canvas'); });
  const sameScene = () => page.evaluate((isStatic) => isStatic
    ? Boolean(document.querySelector('[data-testid="static-scene"]')) && !document.querySelector('.scene-canvas canvas')
    : Boolean(window.__lookingBackCanvas && window.__lookingBackCanvas === document.querySelector('.scene-canvas canvas')), staticMode);
  const neighbourhood = () => page.evaluate((isStatic) => {
    if (isStatic) {
      const svg = document.querySelector('.static-neighbourhood svg');
      const home = svg?.querySelector('.gaia-home');
      return {
        year: Number(new URL(location.href).searchParams.get('gaiaTime') ?? 0),
        sources: svg?.querySelectorAll('.gaia-star').length ?? 0,
        nasa: svg?.querySelectorAll('.nasa-exoplanet-host').length ?? 0,
        observer: svg?.getAttribute('data-gaia-observer'),
        frame: Boolean(svg?.querySelector('.galactic-plane-guide')),
        homePositionPc: home?.getAttribute('data-relative-position-pc')?.split(',').map(Number) ?? [],
        homeDistancePc: Number(home?.getAttribute('data-observer-distance-pc')),
        homeDisplay: home?.getAttribute('data-display-position')?.split(',').map(Number) ?? [],
      };
    }
    const data = document.querySelector('.scene-canvas')?.dataset;
    return {
      year: Number(data?.gaiaYearOffset),
      sources: Number(data?.gaiaCatalogueCount),
      nasa: data?.nasaHostNames ? JSON.parse(data.nasaHostNames).length : 0,
      observer: data?.gaiaObserver,
      frame: data?.galacticFrame === 'on',
      homePositionPc: data?.gaiaHomePositionPc?.split(',').map(Number) ?? [],
      homeDistancePc: Number(data?.gaiaHomeDistancePc),
      homeDisplay: data?.gaiaHomeDisplay?.split(',').map(Number) ?? [],
    };
  }, staticMode);
  const matchesHome = (actual, offset) => {
    const expected = independentGaiaSunView(barnard, offset);
    const tolerance = staticMode ? 1e-10 : 0.000002;
    const vectorMatches = (actualVector, expectedVector) => actualVector.length === 3 && actualVector.every((value, index) => Math.abs(value - expectedVector[index]) < tolerance);
    return vectorMatches(actual.homePositionPc, expected.relativePositionPc) && vectorMatches(actual.homeDisplay, expected.displayPosition) && Math.abs(actual.homeDistancePc - expected.observerDistancePc) < tolerance;
  };
  const geometryCheck = async (view, step) => {
    await page.locator('.story-controls').evaluate(async (element) => {
      const container = element.closest('.story-active') ?? element;
      // The ancestor's intro-arrive transform scales every control. Descendant
      // hover transitions can be cancelled as controls move under the pointer;
      // their rejected finished promises are irrelevant to container geometry.
      await Promise.all(container.getAnimations().map((animation) => animation.finished));
    });
    const geometry = await page.evaluate((currentView) => {
      const box = (selector) => {
        const element = document.querySelector(selector);
        if (!element) return null;
        const rect = element.getBoundingClientRect();
        return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, width: rect.width, height: rect.height };
      };
      const overlaps = (a, b) => Boolean(a && b && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5);
      const narrative = box(currentView === 'neighbourhood' ? '.neighbourhood-copy' : `.${currentView}-copy`);
      const method = box('.neighbourhood-copy .gaia-method');
      const time = box('.gaia-time');
      const disclosure = box('.expedition-disclosure');
      const context = box('.scene-context');
      const credit = box('.earth-credit');
      const home = box('.home-marker');
      const storyControls = box('.story-controls');
      return {
        narrative,
        method,
        time,
        disclosure,
        context,
        credit,
        home,
        storyControls,
        controls: [...document.querySelectorAll('.story-controls button')].map((element) => {
          const rect = element.getBoundingClientRect();
          return { label: element.getAttribute('aria-label') ?? element.textContent, top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, width: rect.width, height: rect.height };
        }),
        earthCreditOverlap: overlaps(narrative, credit),
        methodContextOverlap: overlaps(method, context),
        methodDisclosureOverlap: overlaps(method, disclosure),
        lookbackHomeOverlap: overlaps(narrative, home),
        lookbackDisclosureOverlap: overlaps(narrative, disclosure),
        width: innerWidth,
      };
    }, view);
    const targets = geometry.controls.length === (step === 1 ? 5 : 6) && geometry.controls.every((control) => control.width >= 44 && control.height >= 44 && control.left >= 0 && control.right <= geometry.width);
    let composition;
    if (mobile && view === 'earth') composition = geometry.narrative.bottom <= geometry.credit.top + 1;
    else if (mobile && view === 'neighbourhood') composition = geometry.narrative.bottom <= geometry.time.top + 1 && geometry.method.bottom <= geometry.time.top + 1 && geometry.time.bottom <= geometry.disclosure.top + 1;
    else if (mobile && view === 'lookback') composition = geometry.narrative.bottom <= geometry.home.top + 1 && geometry.home.bottom <= geometry.storyControls.top + 1 && geometry.storyControls.bottom <= geometry.disclosure.top + 1;
    else if (view === 'earth') composition = !geometry.earthCreditOverlap;
    else if (view === 'neighbourhood') composition = !geometry.methodContextOverlap && !geometry.methodDisclosureOverlap;
    else composition = !geometry.lookbackHomeOverlap && !geometry.lookbackDisclosureOverlap;
    check(`${label}: Looking Back ${view} keeps 44px controls clear of scientific instruments`, targets && composition, geometry);
  };

  const trappistE = archiveRows.find((row) => row.pl_name === 'TRAPPIST-1 e');
  if (!trappistE || trappistE.ra === null || trappistE.dec === null || trappistE.sy_dist === null) throw new Error('Looking Back requires complete preserved TRAPPIST-1 e archive geometry.');
  const trappistRa = trappistE.ra * Math.PI / 180;
  const trappistDec = trappistE.dec * Math.PI / 180;
  const expectedLookbackCamera = [Math.cos(trappistDec) * Math.cos(trappistRa) * 42, Math.sin(trappistDec) * 42, Math.cos(trappistDec) * Math.sin(trappistRa) * 42];

  await wait('atlas');
  await activate(page.getByRole('button', { name: 'Follow a curated journey' }));
  await page.getByRole('dialog').waitFor();
  const storyStart = page.getByRole('button', { name: 'Begin the three-moment return' });
  await storyStart.scrollIntoViewIfNeeded();
  check(`${label}: five authored stories join—not replace—the three catalogue journeys`, await page.locator('.authored-story').count() === 5 && await page.locator('.authored-story[data-story="looking-back"]').isVisible() && await page.locator('.journey-list article').count() === 3 && await page.locator('.journey-list article').first().locator('.journey-stops button').count() === 7);
  const fallbackNoticeSuppressed = !staticMode || await page.locator('.fallback-notice').count() === 0;
  await capture('journeys');
  await activate(storyStart);
  await wait('earth');
  await rememberCanvas();
  check(`${label}: Looking Back opens at the exact Earth moment on the persistent scene`, new URL(page.url()).search === '?story=looking-back&storyStep=1' && await page.locator('.app').getAttribute('data-story') === 'looking-back' && await page.locator('.story-moment-nav button').count() === 3 && await page.locator('.earth-copy > p').textContent().then((text) => text?.includes('not a live cloud view')) && await sameScene());
  if (staticMode) check(`${label}: Stories suppresses the fallback notice over its title and closing restores the rendering status`, fallbackNoticeSuppressed && await page.locator('.fallback-notice').isVisible());
  await noOverflow(page, `${label} Looking Back Earth`);
  await geometryCheck('earth', 1);
  await capture('earth');

  await activate(page.getByRole('button', { name: 'Look back from Barnard’s Star' }));
  await wait('neighbourhood');
  let gaiaState = await neighbourhood();
  check(`${label}: moment two derives the Barnard observer and exact opposite-vector home`, new URL(page.url()).search === '?view=neighbourhood&story=looking-back&storyStep=2&gaiaObserver=barnard' && gaiaState.sources === 383 && gaiaState.nasa === 0 && gaiaState.observer === 'barnard' && !gaiaState.frame && matchesHome(gaiaState, 0) && await sameScene() && await page.locator('.neighbourhood-copy > p').textContent().then((text) => text?.includes('exact negative observer vector') && text?.includes('not an observed sky')));
  await activate(page.getByRole('button', { name: 'Next 1,000 years' }));
  await page.waitForFunction(() => new URL(location.href).searchParams.get('gaiaTime') === '1000' && document.querySelector('.app')?.dataset.storyStep === '2');
  await activate(page.getByRole('button', { name: 'Show the Galactic frame guides' }));
  await page.waitForFunction(() => new URL(location.href).searchParams.get('galacticFrame') === '1');
  await wait('neighbourhood');
  gaiaState = await neighbourhood();
  const barnardUrl = page.url();
  check(`${label}: selected time and frame remain exact inside the canonical Barnard moment`, new URL(page.url()).search === '?view=neighbourhood&story=looking-back&storyStep=2&gaiaTime=1000&gaiaObserver=barnard&galacticFrame=1' && gaiaState.year === 1000 && gaiaState.sources === 383 && gaiaState.nasa === 0 && gaiaState.observer === 'barnard' && gaiaState.frame && matchesHome(gaiaState, 1000) && await sameScene());
  await noOverflow(page, `${label} Looking Back Barnard`);
  await geometryCheck('neighbourhood', 2);
  if (staticMode) check(`${label}: equivalent SVG reconstruction retains the derived home vector and all 383 visible sources`, await page.locator('.static-neighbourhood svg').isVisible() && matchesHome(gaiaState, 1000) && gaiaState.sources === 383 && await sameScene());
  await capture('barnard');

  await activate(page.getByRole('button', { name: 'Previous moment' }));
  await wait('earth');
  check(`${label}: Previous restores Earth without replacing the persistent scene`, new URL(page.url()).search === '?story=looking-back&storyStep=1' && await sameScene());
  await activate(page.getByRole('button', { name: 'Moment 2: From Barnard’s Star' }));
  await wait('neighbourhood');
  gaiaState = await neighbourhood();
  check(`${label}: direct moment navigation restores the exact Barnard time, frame, and geometry`, page.url() === barnardUrl && gaiaState.frame && matchesHome(gaiaState, 1000) && await sameScene());

  await activate(page.getByRole('button', { name: 'Look back from TRAPPIST-1' }));
  await wait('lookback');
  const lookbackCamera = staticMode ? null : await page.evaluate(() => ({ ...window.__OTHER_WORLDS__?.camera }));
  const cameraMatches = staticMode || ['x', 'y', 'z'].every((key, index) => Math.abs(lookbackCamera[key] - expectedLookbackCamera[index]) < 0.000002);
  check(`${label}: final moment exactly reverses preserved TRAPPIST-1 e archive geometry`, new URL(page.url()).search === '?planet=TRAPPIST-1+e&view=lookback&story=looking-back&storyStep=3' && cameraMatches && await page.locator('.home-marker').isVisible() && await page.locator('.lookback-copy > p').textContent().then((text) => text?.includes('Earth remains unresolved') && text?.includes('not an observed sky') && text?.includes(`Published Earth–system distance: ${trappistE.sy_dist.toFixed(2)} pc`)) && await sameScene(), { expectedLookbackCamera, lookbackCamera, sourceDistancePc: trappistE.sy_dist });
  if (staticMode) check(`${label}: static look-back names the same archive distance and unresolved Earth`, await page.locator('.static-home-sun').getAttribute('aria-label').then((text) => text?.includes(`TRAPPIST-1 towards the Sun and unresolved Earth, ${trappistE.sy_dist.toFixed(2)} parsecs`)) && await sameScene());
  if (label.includes('reduced-motion')) check(`${label}: Looking Back has explicit moments without animation or timed playback`, await page.locator('.story-controls').evaluate((element) => getComputedStyle(element).animationName === 'none') && await page.locator('.journey-wipe').evaluate((element) => getComputedStyle(element).display === 'none') && await page.getByRole('button', { name: /Play/ }).count() === 0);
  await noOverflow(page, `${label} Looking Back look-back`);
  await geometryCheck('lookback', 3);
  await capture('lookback');

  await activate(page.getByRole('button', { name: 'Previous moment' }));
  await wait('neighbourhood');
  check(`${label}: Previous from look-back restores the selected Barnard moment`, page.url() === barnardUrl && matchesHome(await neighbourhood(), 1000));
  await activate(page.getByRole('button', { name: 'Moment 3: From TRAPPIST-1' }));
  await wait('lookback');

  const shareTrigger = page.getByRole('button', { name: 'Share this moment' });
  await activate(shareTrigger);
  await page.getByRole('dialog', { name: 'Share this perspective.' }).waitFor();
  await page.locator('.story-share-dialog').evaluate(async (dialog) => { await Promise.all(dialog.getAnimations().map((animation) => animation.finished)); });
  const shareInput = page.locator('#story-exact-link');
  const sharedUrl = await shareInput.inputValue();
  check(`${label}: Looking Back Share preserves the exact canonical world and continuous scene`, sharedUrl === page.url() && sharedUrl.includes('planet=TRAPPIST-1+e') && sharedUrl.includes('story=looking-back') && sharedUrl.includes('storyStep=3') && !sharedUrl.includes('share=') && await sameScene() && await page.locator('.story-share-preview').textContent().then((text) => text?.includes('not an observed sky')));
  await page.keyboard.press('Shift+Tab');
  check(`${label}: Looking Back Share contains reverse keyboard focus`, await page.evaluate(() => document.querySelector('.story-share-dialog')?.contains(document.activeElement) && document.activeElement?.textContent?.includes('Copy exact story link')));
  await page.keyboard.press('Tab');
  check(`${label}: Looking Back Share wraps forward focus to close`, await page.locator('.story-share-dialog').getByRole('button', { name: 'Close story sharing' }).evaluate((element) => document.activeElement === element));
  if (mobile) {
    check(`${label}: mobile Looking Back Share keeps link and copy action tappable`, await shareInput.evaluate((element) => element.getBoundingClientRect().height >= 44) && await page.getByRole('button', { name: 'Copy exact story link' }).evaluate((element) => element.getBoundingClientRect().height >= 44));
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('Clipboard blocked for Looking Back validation')) } }));
    await activate(page.getByRole('button', { name: 'Copy exact story link' }));
    check(`${label}: blocked clipboard selects the exact Looking Back link for manual recovery`, await shareInput.evaluate((element) => document.activeElement === element && element.selectionStart === 0 && element.selectionEnd === element.value.length));
  } else if (label === 'desktop') {
    await page.getByRole('button', { name: 'Copy exact story link' }).click();
    check(`${label}: copied Looking Back link is the exact reopen URL`, await page.evaluate(() => navigator.clipboard.readText()) === sharedUrl);
  }
  await noOverflow(page, `${label} Looking Back Share`);
  await capture('share');
  await page.keyboard.press('Escape');
  check(`${label}: Escape closes Looking Back Share and restores its trigger`, await page.getByRole('dialog').count() === 0 && await shareTrigger.evaluate((element) => document.activeElement === element));

  await page.goto(sharedUrl, { waitUntil: 'networkidle' });
  await wait('lookback');
  await rememberCanvas();
  check(`${label}: exact reopen restores the canonical TRAPPIST-1 look-back`, page.url() === sharedUrl && await page.locator('.app').getAttribute('data-story') === 'looking-back' && await page.locator('.app').getAttribute('data-story-step') === '3' && await page.locator('.home-marker').isVisible() && await sameScene());
  await activate(page.getByRole('button', { name: 'Leave the story' }));
  check(`${label}: Leave story retains ordinary look-back and its route to the portrait`, !page.url().includes('story=') && page.url().includes('planet=TRAPPIST-1+e') && page.url().includes('view=lookback') && await page.getByRole('button', { name: 'Resume TRAPPIST-1 e' }).isVisible());

  await page.goto(sharedUrl, { waitUntil: 'networkidle' });
  await wait('lookback');
  await activate(page.getByRole('button', { name: 'Return to Earth', exact: true }));
  await wait('earth');
  check(`${label}: final Looking Back action returns home and clears story and remote destination`, !page.url().includes('story=') && !page.url().includes('planet=') && await page.locator('.app').getAttribute('data-story') === null && await page.getByRole('button', { name: 'Leave Earth' }).isVisible());

  await page.goto(barnardUrl, { waitUntil: 'networkidle' });
  await wait('neighbourhood');
  await activate(page.getByRole('button', { name: 'Return to the Sun observer' }));
  await page.waitForFunction(() => !document.querySelector('.app')?.dataset.story && document.querySelector('.app')?.dataset.view === 'neighbourhood');
  check(`${label}: ordinary observer navigation exits Looking Back without losing selected context`, !page.url().includes('story=') && !page.url().includes('gaiaObserver=') && page.url().includes('gaiaTime=1000') && page.url().includes('galacticFrame=1') && (await neighbourhood()).observer === 'sun' && (await neighbourhood()).sources === 384 && (await neighbourhood()).nasa === 96);
  await page.goBack({ waitUntil: 'networkidle' });
  await wait('neighbourhood');
  check(`${label}: browser Back restores the authored Barnard moment after observer exit`, page.url() === barnardUrl && await page.locator('.app').getAttribute('data-story') === 'looking-back' && matchesHome(await neighbourhood(), 1000));
  await page.goForward({ waitUntil: 'networkidle' });
  await page.waitForFunction(() => !document.querySelector('.app')?.dataset.story && new URL(location.href).searchParams.get('gaiaTime') === '1000');
  check(`${label}: browser Forward restores ordinary Sun-observer exploration`, !page.url().includes('story=') && !page.url().includes('gaiaObserver=') && (await neighbourhood()).observer === 'sun');

  await page.goto(`${base}/?view=neighbourhood&story=looking-back&storyStep=2&gaiaTime=1000&gaiaObserver=sun&galacticFrame=1`, { waitUntil: 'networkidle' });
  await wait('neighbourhood');
  check(`${label}: contradictory observer input is replaced by the canonical initial URL and geometry`, new URL(page.url()).search === '?view=neighbourhood&story=looking-back&storyStep=2&gaiaTime=1000&gaiaObserver=barnard&galacticFrame=1' && matchesHome(await neighbourhood(), 1000));
  await page.goto(`${base}/?planet=K2-18+b&view=lookback&story=looking-back&storyStep=3&from=atlas`, { waitUntil: 'networkidle' });
  await wait('lookback');
  check(`${label}: contradictory world input is replaced by the canonical TRAPPIST-1 initial URL`, page.url() === sharedUrl && await page.locator('.app').getAttribute('data-story') === 'looking-back' && await page.locator('.lookback-copy > p').textContent().then((text) => text?.includes(`Published Earth–system distance: ${trappistE.sy_dist.toFixed(2)} pc`)));
  await page.goto(`${base}/?view=earth&story=looking-back&storyStep=2`, { waitUntil: 'networkidle' });
  await wait('earth');
  check(`${label}: misplaced Looking Back state fails closed to ordinary Earth`, await page.locator('.app').getAttribute('data-story') === null && await page.getByRole('button', { name: 'Begin You Are Here' }).isVisible());
  await page.goto(`${base}/?view=atlas`, { waitUntil: 'networkidle' });
  await wait('atlas');
}

async function exerciseYouAreHereStory(page, label, { staticMode = false, mobile = false, capturePrefix = null } = {}) {
  const activate = (locator) => mobile ? locator.tap() : locator.click();
  const wait = async (view) => {
    if (staticMode) await page.waitForFunction((expected) => document.querySelector('.app')?.dataset.view === expected && !document.querySelector('.loading-state'), view);
    else await ready(page, view);
  };
  const capture = async (name) => { if (capturePrefix) await shot(page, `${capturePrefix}-${name}`); };
  const rememberCanvas = () => page.evaluate(() => { window.__youAreHereCanvas = document.querySelector('.scene-canvas canvas'); });
  const sameScene = () => page.evaluate((isStatic) => isStatic
    ? Boolean(document.querySelector('[data-testid="static-scene"]')) && !document.querySelector('.scene-canvas canvas')
    : Boolean(window.__youAreHereCanvas && window.__youAreHereCanvas === document.querySelector('.scene-canvas canvas')), staticMode);
  const neighbourhood = () => page.evaluate((isStatic) => {
    if (isStatic) return {
      sources: document.querySelectorAll('.static-neighbourhood .gaia-star').length,
      nasa: document.querySelectorAll('.static-neighbourhood .nasa-exoplanet-host').length,
      observer: document.querySelector('.static-neighbourhood svg')?.getAttribute('data-gaia-observer'),
      frame: Boolean(document.querySelector('.static-neighbourhood .galactic-plane-guide')),
    };
    const data = document.querySelector('.scene-canvas')?.dataset;
    return { sources: Number(data?.gaiaCatalogueCount), nasa: data?.nasaHostNames ? JSON.parse(data.nasaHostNames).length : 0, observer: data?.gaiaObserver, frame: data?.galacticFrame === 'on' };
  }, staticMode);
  const geometryCheck = async (view) => {
    if (!mobile) return;
    const geometry = await page.evaluate((currentView) => {
      const box = (selector) => {
        const element = document.querySelector(selector);
        if (!element) return null;
        const rect = element.getBoundingClientRect();
        return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, width: rect.width, height: rect.height };
      };
      const controls = [...document.querySelectorAll('.story-controls button')].map((element) => {
        const rect = element.getBoundingClientRect();
        return { label: element.getAttribute('aria-label') ?? element.textContent, top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, width: rect.width, height: rect.height };
      });
      const fingerprint = document.querySelector('.system-fingerprint');
      const safeFrame = document.querySelector('.scene-canvas')?.getAttribute('data-safe-frame')?.split(',').map(Number) ?? null;
      return {
        controls,
        storyControls: box('.story-controls'),
        narrative: box(currentView === 'system' ? '.world-intro' : `.${currentView}-copy`),
        time: box(currentView === 'solar' ? '.solar-time' : '.gaia-time'),
        sibling: box('.sibling-rail'),
        actions: box('.system-actions'),
        disclosure: box('.expedition-disclosure'),
        credit: box('.earth-credit'),
        home: box('.home-marker'),
        fingerprint: box('.system-fingerprint'),
        fingerprintVisible: fingerprint ? getComputedStyle(fingerprint).display !== 'none' && fingerprint.getBoundingClientRect().width > 0 : false,
        safeFrameHeight: safeFrame?.length === 4 ? safeFrame[3] - safeFrame[1] : null,
        width: innerWidth,
      };
    }, view);
    const targets = geometry.controls.length === (view === 'earth' ? 7 : 8) && geometry.controls.every((control) => control.width >= 44 && control.height >= 44 && control.left >= 0 && control.right <= geometry.width);
    let composition = true;
    if (view === 'solar') composition = geometry.narrative.bottom <= geometry.time.top + 1 && geometry.time.bottom <= geometry.disclosure.top + 1 && geometry.safeFrameHeight >= 110;
    else if (view === 'neighbourhood') composition = geometry.narrative.bottom <= geometry.time.top + 1 && geometry.time.bottom <= geometry.disclosure.top + 1;
    else if (view === 'system') composition = geometry.narrative.bottom <= geometry.sibling.top + 1 && geometry.sibling.bottom <= geometry.actions.top + 1 && !geometry.fingerprintVisible;
    else if (view === 'earth') composition = geometry.narrative.bottom <= geometry.credit.top + 1;
    else if (view === 'lookback') composition = geometry.narrative.bottom <= geometry.home.top + 1 && geometry.home.bottom <= geometry.storyControls.top + 1 && geometry.storyControls.bottom <= geometry.disclosure.top + 1;
    check(`${label}: ${view} story controls are 44px and clear the scientific instruments`, targets && composition, geometry);
  };

  await page.goto(base, { waitUntil: 'networkidle' });
  await wait('earth');
  await rememberCanvas();
  check(`${label}: Earth offers the authored You Are Here route`, await page.getByRole('button', { name: 'Begin You Are Here' }).isVisible() && await page.getByRole('button', { name: 'Leave Earth' }).isVisible());
  await activate(page.getByRole('button', { name: 'Begin You Are Here' }));
  await wait('earth');
  check(`${label}: opening is the exact Earth moment on the persistent scene`, new URL(page.url()).search === '?story=you-are-here&storyStep=1' && await page.locator('.app').getAttribute('data-story') === 'you-are-here' && await page.locator('.story-moment-nav button').count() === 5 && await page.locator('.earth-copy > p').textContent().then((text) => text?.includes('not a live cloud view')) && await sameScene());
  await noOverflow(page, `${label} You Are Here Earth`);
  await geometryCheck('earth');
  await capture('earth');

  await activate(page.getByRole('button', { name: 'See our Solar System' }));
  await wait('solar');
  check(`${label}: moment two retains the selected-epoch Solar instrument and eight real bodies`, new URL(page.url()).search === '?view=solar&story=you-are-here&storyStep=2' && await page.locator('.solar-worlds li').count() === 8 && await page.locator('.solar-time').isVisible() && await sameScene());
  await activate(page.getByRole('button', { name: 'Next day' }));
  const solarStoryUrl = page.url();
  check(`${label}: Solar epoch remains exact inside the authored moment`, new URL(page.url()).searchParams.get('epoch') === '2026-11-27T00:00:00.000Z' && new URL(page.url()).searchParams.get('storyStep') === '2' && await page.locator('.solar-time time').getAttribute('datetime') === '2026-11-27T00:00:00.000Z');
  if (staticMode || label.includes('reduced-motion')) check(`${label}: Solar story has explicit steps without timed playback`, await page.getByRole('button', { name: /Play model time/ }).count() === 0 && await page.locator('.story-controls').evaluate((element) => getComputedStyle(element).animationName === 'none'));
  await noOverflow(page, `${label} You Are Here Solar`);
  await geometryCheck('solar');
  await capture('solar');

  await activate(page.getByRole('button', { name: 'Travel to nearby suns' }));
  await wait('neighbourhood');
  let gaiaState = await neighbourhood();
  check(`${label}: moment three enters the real Sun-observer neighbourhood on the same canvas`, new URL(page.url()).search === '?view=neighbourhood&story=you-are-here&storyStep=3' && gaiaState.sources === 384 && gaiaState.nasa === 96 && gaiaState.observer === 'sun' && await sameScene());
  await activate(page.getByRole('button', { name: 'Next 1,000 years' }));
  await activate(page.getByRole('button', { name: 'Show the Galactic frame guides' }));
  gaiaState = await neighbourhood();
  check(`${label}: Gaia selected time and Galactic frame remain exact within the story`, new URL(page.url()).search === '?view=neighbourhood&story=you-are-here&storyStep=3&gaiaTime=1000&galacticFrame=1' && gaiaState.frame && gaiaState.sources === 384 && gaiaState.nasa === 96);
  await noOverflow(page, `${label} You Are Here neighbourhood`);
  await geometryCheck('neighbourhood');
  await capture('neighbourhood');

  await activate(page.getByRole('button', { name: 'Approach TRAPPIST-1' }));
  await wait('system');
  check(`${label}: moment four arrives at the real seven-world TRAPPIST-1 system`, new URL(page.url()).search === '?planet=TRAPPIST-1+e&view=system&story=you-are-here&storyStep=4' && await page.locator('.sibling-rail button').count() === 7 && await page.locator('.world-intro > p').textContent().then((text) => text?.includes('phases illustrative')) && await sameScene());
  await noOverflow(page, `${label} You Are Here system`);
  await geometryCheck('system');
  if (staticMode) await checkStaticSystemStoryClearance(page, label);
  await capture('system');

  await activate(page.getByRole('button', { name: 'Look back toward home' }));
  await wait('lookback');
  check(`${label}: final moment preserves archive direction and schematic—not observed—truth`, new URL(page.url()).search === '?planet=TRAPPIST-1+e&view=lookback&story=you-are-here&storyStep=5' && await page.locator('.home-marker').isVisible() && await page.locator('.lookback-copy > p').textContent().then((text) => text?.includes('not an observed view') && text?.includes('Published Earth–system distance')) && await page.getByText('Schematic look-back · archive direction · distance compressed · not an observed view', { exact: true }).isVisible() && await sameScene());
  await noOverflow(page, `${label} You Are Here look-back`);
  await geometryCheck('lookback');
  await capture('lookback');

  const shareTrigger = page.getByRole('button', { name: 'Share this moment' });
  await activate(shareTrigger);
  await page.getByRole('dialog', { name: 'Share this perspective.' }).waitFor();
  await page.locator('.story-share-dialog').evaluate(async (dialog) => { await Promise.all(dialog.getAnimations().map((animation) => animation.finished)); });
  const shareInput = page.locator('#story-exact-link');
  const sharedUrl = await shareInput.inputValue();
  check(`${label}: look-back Share is the exact canonical story URL`, sharedUrl === page.url() && sharedUrl.includes('planet=TRAPPIST-1+e') && sharedUrl.includes('storyStep=5') && !sharedUrl.includes('share=') && await page.locator('.story-share-preview').textContent().then((text) => text?.includes('not an observed view')) && await sameScene());
  await page.keyboard.press('Shift+Tab');
  check(`${label}: You Are Here Share contains reverse keyboard focus`, await page.evaluate(() => document.querySelector('.story-share-dialog')?.contains(document.activeElement) && document.activeElement?.textContent?.includes('Copy exact story link')));
  if (mobile) {
    check(`${label}: mobile story Share keeps exact link and copy action tappable`, await shareInput.evaluate((element) => element.getBoundingClientRect().height >= 44) && await page.getByRole('button', { name: 'Copy exact story link' }).evaluate((element) => element.getBoundingClientRect().height >= 44));
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('Clipboard blocked for You Are Here validation')) } }));
    await activate(page.getByRole('button', { name: 'Copy exact story link' }));
    check(`${label}: blocked clipboard selects the You Are Here link for manual recovery`, await shareInput.evaluate((element) => document.activeElement === element && element.selectionStart === 0 && element.selectionEnd === element.value.length));
  } else if (label === 'desktop') {
    await page.getByRole('button', { name: 'Copy exact story link' }).click();
    check(`${label}: copied You Are Here link exactly restores look-back home`, await page.evaluate(() => navigator.clipboard.readText()) === sharedUrl);
  }
  await noOverflow(page, `${label} You Are Here Share`);
  await capture('share');
  await page.keyboard.press('Escape');
  check(`${label}: Escape restores the You Are Here Share trigger`, await page.getByRole('dialog').count() === 0 && await shareTrigger.evaluate((element) => document.activeElement === element));

  await page.goto(sharedUrl, { waitUntil: 'networkidle' });
  await wait('lookback');
  await rememberCanvas();
  check(`${label}: exact reopen restores the canonical TRAPPIST-1 look-back`, page.url() === sharedUrl && await page.locator('.app').getAttribute('data-story-step') === '5' && await page.locator('.home-marker').isVisible() && await sameScene());
  await activate(page.getByRole('button', { name: 'Previous moment' }));
  await wait('system');
  check(`${label}: Previous returns to the same real system without replacing the canvas`, new URL(page.url()).searchParams.get('storyStep') === '4' && await page.locator('.sibling-rail button').count() === 7 && await sameScene());
  await activate(page.getByRole('button', { name: 'Moment 5: Looking home' }));
  await wait('lookback');
  await activate(page.getByRole('button', { name: 'Leave the story' }));
  check(`${label}: Leave story retains ordinary look-back and its route to the portrait`, !page.url().includes('story=') && page.url().includes('view=lookback') && await page.getByRole('button', { name: 'Resume TRAPPIST-1 e' }).isVisible());

  await page.goto(sharedUrl, { waitUntil: 'networkidle' });
  await wait('lookback');
  await activate(page.getByRole('button', { name: 'Return to Earth', exact: true }));
  await wait('earth');
  check(`${label}: final action returns home and clears the remote story destination`, !page.url().includes('story=') && !page.url().includes('planet=') && await page.getByRole('button', { name: 'Leave Earth' }).isVisible());

  await page.goto(solarStoryUrl, { waitUntil: 'networkidle' });
  await wait('solar');
  check(`${label}: exact Solar story reopen restores the selected UTC epoch`, new URL(page.url()).searchParams.get('epoch') === '2026-11-27T00:00:00.000Z' && await page.locator('.solar-time time').getAttribute('datetime') === '2026-11-27T00:00:00.000Z');

  await page.goto(`${base}/?planet=TRAPPIST-1+e&view=system&story=you-are-here&storyStep=4`, { waitUntil: 'networkidle' });
  await wait('system');
  await activate(page.getByRole('button', { name: 'TRAPPIST-1 b. Archive orbit fields; illustrative phase.', exact: true }));
  await page.getByRole('button', { name: 'Back to nearby suns' }).waitFor();
  check(`${label}: ordinary sibling navigation exits the story without a contradictory canonical planet`, !page.url().includes('story=') && page.url().includes('planet=TRAPPIST-1+b') && await page.locator('.app').getAttribute('data-story') === null && await page.getByRole('button', { name: 'Back to nearby suns' }).isVisible());

  await page.goto(`${base}/?view=earth&story=you-are-here&storyStep=2`, { waitUntil: 'networkidle' });
  await wait('earth');
  check(`${label}: misplaced story state fails closed to ordinary Earth`, await page.locator('.app').getAttribute('data-story') === null && await page.getByRole('button', { name: 'Begin You Are Here' }).isVisible());
  await activate(page.getByRole('button', { name: 'Explore the exoplanet atlas' }));
  await wait('atlas');
}

async function checkStaticSystemStoryClearance(page, label) {
  const geometry = await page.evaluate(() => {
    const box = (selector) => {
      const rect = document.querySelector(selector).getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right };
    };
    const overlaps = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
    const note = box('.static-system-home-note');
    const controls = box('.system-actions');
    const siblings = box('.sibling-rail');
    return { note, controls, siblings, clearsControls: !overlaps(note, controls), clearsSiblings: !overlaps(note, siblings) };
  });
  check(`${label}: static system home evidence clears story controls and sibling worlds`, geometry.clearsControls && geometry.clearsSiblings, geometry);
}

async function exerciseEarthComparison(page, label, { staticMode = false, mobile = false, capturePrefix = null } = {}) {
  const activate = (locator) => mobile ? locator.tap() : locator.click();
  const capture = async (name) => { if (capturePrefix) await shot(page, `${capturePrefix}-${name}`); };
  const rounded = (value, digits = 2) => value.toLocaleString('en-US', { maximumFractionDigits: digits });
  const expectedOrbits = 365.25 / trappistEarthArchive.pl_orbper;
  const expectedGravity = trappistEarthArchive.pl_bmasse / trappistEarthArchive.pl_rade ** 2;
  const expectedRows = [
    ['radius', `${rounded(trappistEarthArchive.pl_rade)} R⊕`, '1 R⊕', 'MEASURED', 'NASA pscomppars.pl_rade'],
    ['gravity', `${rounded(expectedGravity)} g`, '1 g', 'DERIVED', 'NASA pl_bmasse ÷ pl_rade²'],
    ['starlight', `${rounded(trappistEarthArchive.pl_insol)} × Earth`, '1 × Earth', 'MEASURED', 'NASA pscomppars.pl_insol'],
  ];
  const beforeUrl = page.url();
  await page.evaluate((isStatic) => {
    window.__earthComparisonScene = isStatic ? document.querySelector('[data-testid="static-scene"]') : document.querySelector('.scene-canvas canvas');
    window.__earthComparisonCamera = window.__OTHER_WORLDS__?.camera ? { ...window.__OTHER_WORLDS__.camera } : null;
  }, staticMode);
  const sameScene = () => page.evaluate((isStatic) => {
    const sameSurface = isStatic
      ? Boolean(window.__earthComparisonScene && window.__earthComparisonScene === document.querySelector('[data-testid="static-scene"]') && !document.querySelector('.scene-canvas canvas'))
      : Boolean(window.__earthComparisonScene && window.__earthComparisonScene === document.querySelector('.scene-canvas canvas'));
    const before = window.__earthComparisonCamera;
    const current = window.__OTHER_WORLDS__?.camera;
    return sameSurface && (!before || Object.keys(before).every((key) => Math.abs(current[key] - before[key]) < 0.000001));
  }, staticMode);

  const trigger = page.locator('.earth-comparison-toggle');
  check(`${label}: Earth comparison is collapsed by default without replacing the ordinary facts`, await trigger.getAttribute('aria-expanded') === 'false' && await trigger.textContent() === 'Compare with Earth' && await page.locator('.wonder-facts').isVisible() && await page.locator('.earth-comparison').count() === 0);
  if (mobile) await activate(trigger);
  else {
    await trigger.focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    check(`${label}: comparison trigger retains a visible keyboard focus ring`, await trigger.evaluate((element) => element.matches(':focus-visible') && getComputedStyle(element).outlineStyle !== 'none' && Number.parseFloat(getComputedStyle(element).outlineWidth) >= 2));
    await page.keyboard.press('Enter');
  }
  await page.locator('.earth-comparison').waitFor();
  const comparison = await page.locator('.earth-comparison').evaluate((element) => ({
    text: element.textContent,
    lede: element.querySelector('.earth-comparison-lede')?.textContent ?? '',
    unknown: element.querySelector('.earth-comparison-unknown')?.textContent ?? '',
    note: element.querySelector('.earth-comparison-note')?.textContent ?? '',
    headings: [...element.querySelectorAll('thead th')].map((heading) => heading.textContent),
    rows: [...element.querySelectorAll('[data-comparison-row]')].map((row) => ({
      id: row.dataset.comparisonRow,
      values: [...row.querySelectorAll('td')].map((cell) => cell.textContent),
      status: row.querySelector('.evidence-chip')?.textContent,
      source: row.querySelector('th small')?.textContent ?? '',
    })),
  }));
  const rowsMatch = comparison.rows.length === expectedRows.length && comparison.rows.every((row, index) => {
    const [id, world, earth, status, source] = expectedRows[index];
    return row.id === id && row.values[0] === world && row.values[1] === earth && row.status === status && row.source.endsWith(source);
  });
  check(`${label}: side-by-side values match independent archive arithmetic and measured/derived labels`, rowsMatch && comparison.headings.join('|') === 'Measure|TRAPPIST-1 e|Earth' && comparison.lede.includes(`≈ ${rounded(expectedOrbits, 1)} orbits in one Earth year`) && comparison.lede.includes(`${trappistEarthArchive.pl_orbper} days around its host; Earth reference: 365.25 days.`), { expectedRows, expectedOrbits, actual: comparison });
  check(`${label}: comparison states its unknowns, unit reference, rounding, and portrait boundary`, comparison.unknown.includes('Unknown from these fields') && comparison.unknown.includes('Atmosphere, surface conditions, oceans, and life') && comparison.unknown.includes('Similar size is not evidence of habitability') && comparison.unknown.includes('IMAGINED') && comparison.note.includes('Earth = 1 is the comparison unit') && comparison.note.includes('uncertainties') && comparison.note.includes('composite-table limits') && !comparison.text.includes('NaN'));
  check(`${label}: opening comparison preserves the exact URL, canvas/still surface, and camera`, page.url() === beforeUrl && await sameScene());
  await noOverflow(page, `${label} Earth comparison`);
  const layout = await page.evaluate(() => {
    const box = (selector) => {
      const rect = document.querySelector(selector).getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, width: rect.width, height: rect.height };
    };
    const panel = document.querySelector('.wonder-panel');
    return {
      panel: box('.wonder-panel'), trigger: box('.earth-comparison-toggle'), table: box('.earth-comparison table'),
      narrative: box('.world-intro'), controls: box(document.querySelector('.story-controls') ? '.story-controls' : '.planet-actions'),
      clientWidth: panel.clientWidth, scrollWidth: panel.scrollWidth, width: innerWidth, height: innerHeight,
    };
  });
  const overlaps = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
  const comparisonGeometry = layout.trigger.width >= 44 && layout.trigger.height >= 44 && layout.panel.left >= 0 && layout.panel.right <= layout.width && layout.panel.top >= 0 && layout.panel.bottom <= layout.height && layout.table.left >= layout.panel.left && layout.table.right <= layout.panel.right && layout.scrollWidth <= layout.clientWidth + 1 && !overlaps(layout.panel, layout.narrative) && !overlaps(layout.panel, layout.controls);
  check(`${label}: comparison has a 44px trigger and bounded table without narrative/control collisions`, comparisonGeometry, layout);
  await capture('earth-comparison');

  const comparisonNote = page.locator('.earth-comparison-note');
  await comparisonNote.scrollIntoViewIfNeeded();
  const limitsVisible = await page.evaluate(() => {
    const panel = document.querySelector('.wonder-panel').getBoundingClientRect();
    const unknown = document.querySelector('.earth-comparison-unknown').getBoundingClientRect();
    const note = document.querySelector('.earth-comparison-note').getBoundingClientRect();
    return unknown.top >= panel.top - 1 && unknown.bottom <= panel.bottom + 1 && note.top >= panel.top - 1 && note.bottom <= panel.bottom + 1;
  });
  check(`${label}: overflow scrolling reaches the explicit unknowns and precision guidance`, limitsVisible);
  await capture('earth-comparison-limits');

  await trigger.scrollIntoViewIfNeeded();
  if (mobile) await activate(trigger);
  else {
    await trigger.focus();
    await page.keyboard.press('Space');
  }
  await page.waitForFunction(() => !document.querySelector('.earth-comparison') && document.querySelector('.wonder-panel')?.scrollTop === 0);
  check(`${label}: closing restores the ordinary facts, trigger focus, scroll origin, and unchanged journey`, await trigger.textContent() === 'Compare with Earth' && await trigger.getAttribute('aria-expanded') === 'false' && await page.locator('.wonder-facts').isVisible() && (mobile || await trigger.evaluate((element) => document.activeElement === element)) && page.url() === beforeUrl && await sameScene());
}

async function exerciseHowDoWeKnow(page, label, { staticMode = false, mobile = false, capturePrefix = null } = {}) {
  const planetName = (await page.locator('.world-intro h1').textContent())?.trim();
  const source = archiveRows.find((row) => row.pl_name === planetName);
  if (!source) throw new Error(`${label}: no independent archive row for ${planetName}`);
  const detectionFields = [
    ['tran_flag', 'Transit'], ['rv_flag', 'Radial velocity'], ['ttv_flag', 'Transit timing'],
    ['pul_flag', 'Pulsar timing'], ['ptv_flag', 'Pulsation timing'], ['ast_flag', 'Astrometry'],
    ['obm_flag', 'Orbital brightness'], ['micro_flag', 'Microlensing'], ['etv_flag', 'Eclipse timing'],
    ['ima_flag', 'Direct imaging'], ['dkin_flag', 'Disk kinematics'],
  ];
  const expectedDetections = detectionFields.filter(([field]) => source[field] === 1).map(([, detection]) => detection);
  const beforeUrl = page.url();
  const beforeHistory = await page.evaluate(() => history.length);
  await page.evaluate((isStatic) => {
    window.__howDoWeKnowScene = isStatic ? document.querySelector('[data-testid="static-scene"]') : document.querySelector('.scene-canvas canvas');
    window.__howDoWeKnowCamera = window.__OTHER_WORLDS__?.camera ? { ...window.__OTHER_WORLDS__.camera } : null;
  }, staticMode);
  const sameScene = () => page.evaluate((isStatic) => {
    const sameSurface = isStatic
      ? Boolean(window.__howDoWeKnowScene && window.__howDoWeKnowScene === document.querySelector('[data-testid="static-scene"]') && !document.querySelector('.scene-canvas canvas'))
      : Boolean(window.__howDoWeKnowScene && window.__howDoWeKnowScene === document.querySelector('.scene-canvas canvas'));
    const before = window.__howDoWeKnowCamera;
    const current = window.__OTHER_WORLDS__?.camera;
    return sameSurface && (!before || Object.keys(before).every((key) => Math.abs(current[key] - before[key]) < 0.000001));
  }, staticMode);
  const capture = async (name) => { if (capturePrefix) await shot(page, `${capturePrefix}-${name}`); };
  const details = page.locator('.evidence-how');
  const summary = details.locator('summary');
  await page.locator('.evidence-panel').evaluate(async (panel) => { await Promise.all(panel.getAnimations().map((animation) => animation.finished)); });
  check(`${label}: How Do We Know is collapsed without hiding the expert evidence path`, await details.evaluate((element) => !element.open) && !await details.locator('.evidence-how-body').isVisible() && await page.getByRole('button', { name: /^MEASURED/ }).getAttribute('aria-pressed') === 'true' && await page.getByRole('button', { name: 'Raw JSON' }).isVisible());
  if (staticMode) check(`${label}: Observatory suppresses the fallback notice over its content`, await page.locator('.fallback-notice').count() === 0);
  await capture('how-do-we-know-collapsed');
  if (mobile) await summary.tap();
  else {
    await summary.focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    check(`${label}: explanation summary has visible keyboard focus`, await summary.evaluate((element) => element.matches(':focus-visible') && getComputedStyle(element).outlineStyle !== 'none' && Number.parseFloat(getComputedStyle(element).outlineWidth) >= 2));
    await page.keyboard.press('Enter');
  }
  await page.waitForFunction(() => document.querySelector('.evidence-how')?.open);
  const explanation = await details.textContent();
  const detectionCopy = expectedDetections.length
    ? explanation.includes(`Positive detection flags: ${expectedDetections.join(' · ')}.`)
    : explanation.includes('No positive detection flags are present in this snapshot.');
  check(`${label}: novice explanation matches the independent discovery and detection fields`, explanation.includes(`For ${source.pl_name}, the archive lists ${source.discoverymethod ?? 'Unknown'} as the discovery method.`) && detectionCopy && explanation.includes('not mean every parameter came from the same observation or publication'), { expectedDetections, discoverymethod: source.discoverymethod, explanation });
  check(`${label}: explanation distinguishes archive-reported, modeled, derived, imagined, and unknown evidence`, explanation.includes('MEASURED means archive-reported here, not necessarily a direct instrument reading.') && explanation.includes('equilibrium temperature, for example, is a modeled source value') && explanation.includes('different references and need not be self-consistent') && explanation.includes('DERIVED marks calculations by Other Worlds') && explanation.includes('surface gravity combines archive mass and radius') && explanation.includes('IMAGINED marks artistic surfaces, palettes, and scene choices, never an observed surface.') && explanation.includes('Missing inputs remain Unknown.'));
  check(`${label}: opening the explanation preserves exact URL, history, scene, and camera`, page.url() === beforeUrl && await page.evaluate(() => history.length) === beforeHistory && await sameScene());
  await noOverflow(page, `${label} How Do We Know`);
  const layout = await page.evaluate(() => {
    const box = (selector) => {
      const rect = document.querySelector(selector).getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, width: rect.width, height: rect.height };
    };
    const panel = document.querySelector('.evidence-panel');
    return { panel: box('.evidence-panel'), summary: box('.evidence-how > summary'), body: box('.evidence-how-body'), clientWidth: panel.clientWidth, scrollWidth: panel.scrollWidth, viewportWidth: innerWidth, viewportHeight: innerHeight };
  });
  check(`${label}: explanation has a 44px summary and bounded horizontal composition`, layout.summary.width >= 44 && layout.summary.height >= 44 && layout.panel.left >= 0 && layout.panel.right <= layout.viewportWidth && layout.panel.top >= 0 && layout.panel.bottom <= layout.viewportHeight && layout.body.left >= layout.panel.left && layout.body.right <= layout.panel.right && layout.scrollWidth <= layout.clientWidth + 1, layout);
  await capture('how-do-we-know');
  const finalSection = details.locator('section').last();
  await finalSection.scrollIntoViewIfNeeded();
  check(`${label}: overflow scrolling reaches derived, imagined, and unknown guidance`, await finalSection.evaluate((element) => {
    const section = element.getBoundingClientRect();
    const panel = document.querySelector('.evidence-panel').getBoundingClientRect();
    return section.top >= panel.top - 1 && section.bottom <= panel.bottom + 1 && element.textContent.includes('Missing inputs remain Unknown.');
  }));
  await capture('how-do-we-know-limits');
  await page.getByRole('button', { name: /^DERIVED/ }).click();
  check(`${label}: expert calculation remains available while the explanation is open`, await details.evaluate((element) => element.open) && await page.getByText('g = 9.80665 × pl_bmasse / pl_rade²', { exact: true }).isVisible());
  if (label.includes('reduced-motion')) check(`${label}: disclosure and icon retain reduced-motion behavior`, await details.locator('summary svg').evaluate((element) => getComputedStyle(element).transitionDuration === '0s') && await page.locator('.evidence-panel').evaluate((element) => getComputedStyle(element).animationName === 'none'));
  await page.getByRole('button', { name: /^MEASURED/ }).click();
  await summary.scrollIntoViewIfNeeded();
  if (mobile) await summary.tap();
  else {
    await summary.focus();
    await page.keyboard.press('Space');
  }
  await page.waitForFunction(() => !document.querySelector('.evidence-how')?.open);
  check(`${label}: closing restores the collapsed explanation, measured audit, focus, and unchanged journey`, !await details.locator('.evidence-how-body').isVisible() && await page.getByRole('button', { name: /^MEASURED/ }).getAttribute('aria-pressed') === 'true' && (mobile || await summary.evaluate((element) => document.activeElement === element)) && page.url() === beforeUrl && await page.evaluate(() => history.length) === beforeHistory && await sameScene());
  await page.locator('.evidence-panel').evaluate((panel) => { panel.scrollTop = 0; });
}

async function exerciseWorldStory(page, label, { staticMode = false, mobile = false, capturePrefix = null } = {}) {
  const activate = (locator) => mobile ? locator.tap() : locator.click();
  const wait = async (view) => {
    if (staticMode) await page.waitForFunction((expected) => document.querySelector('.app')?.dataset.view === expected && !document.querySelector('.loading-state'), view);
    else await ready(page, view);
  };
  const capture = async (name) => { if (capturePrefix) await shot(page, `${capturePrefix}-${name}`); };
  const rememberScene = () => page.evaluate(() => { window.__worldStoryCanvas = document.querySelector('.scene-canvas canvas'); });
  const sameScene = () => page.evaluate((isStatic) => isStatic
    ? Boolean(document.querySelector('[data-testid="static-scene"]')) && !document.querySelector('.scene-canvas canvas')
    : Boolean(window.__worldStoryCanvas && window.__worldStoryCanvas === document.querySelector('.scene-canvas canvas')), staticMode);
  const geometryCheck = async (view) => {
    if (!mobile) return;
    const geometry = await page.evaluate((currentView) => {
      const box = (selector) => {
        const element = document.querySelector(selector);
        if (!element) return null;
        const rect = element.getBoundingClientRect();
        return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, width: rect.width, height: rect.height };
      };
      return {
        narrative: box(currentView === 'lookback' ? '.lookback-copy' : '.world-intro'),
        controls: [...document.querySelectorAll('.story-controls button')].map((element) => {
          const rect = element.getBoundingClientRect();
          return { label: element.getAttribute('aria-label') ?? element.textContent, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height, left: rect.left, right: rect.right };
        }),
        storyControls: box('.story-controls'),
        guide: box('.wonder-panel'),
        sibling: box('.sibling-rail'),
        actions: box(currentView === 'planet' ? '.planet-actions' : '.system-actions'),
        disclosure: box('.expedition-disclosure'),
        home: box('.home-marker'),
        width: innerWidth,
        height: innerHeight,
      };
    }, view);
    const overlap = geometry.controls.some((control, index) => geometry.controls.slice(index + 1).some((other) => Math.min(control.right, other.right) - Math.max(control.left, other.left) > 0.5 && Math.min(control.bottom, other.bottom) - Math.max(control.top, other.top) > 0.5));
    const targets = geometry.controls.length === (view === 'system' ? 5 : 6) && !overlap && geometry.controls.every((control) => control.width >= 44 && control.height >= 44 && control.left >= 0 && control.right <= geometry.width);
    let composition = true;
    if (view === 'system') composition = geometry.narrative.bottom <= geometry.sibling.top + 1 && geometry.sibling.bottom <= geometry.actions.top + 1;
    else if (view === 'planet') composition = geometry.narrative.bottom <= geometry.guide.top + 1 && geometry.guide.bottom <= geometry.storyControls.top + 1 && geometry.storyControls.bottom <= geometry.height;
    else if (view === 'lookback') composition = geometry.narrative.bottom <= geometry.home.top + 1 && geometry.home.bottom <= geometry.storyControls.top + 1 && geometry.storyControls.bottom <= geometry.disclosure.top + 1;
    check(`${label}: ${view} encounter controls are 44px and preserve the portrait/scientific composition`, targets && composition, geometry);
  };

  await wait('atlas');
  await activate(page.getByRole('button', { name: 'Follow a curated journey' }));
  await page.getByRole('dialog').waitFor();
  check(`${label}: five authored stories join—not replace—the three catalogue journeys`, await page.locator('.authored-story').count() === 5 && await page.locator('.journey-list article').count() === 3 && await page.locator('.journey-list article').first().locator('.journey-stops button').count() === 7);
  await activate(page.getByRole('button', { name: 'Begin the three-moment encounter' }));
  await wait('system');
  await rememberScene();
  check(`${label}: encounter opens the canonical seven-world TRAPPIST-1 system on the persistent scene`, new URL(page.url()).search === '?planet=TRAPPIST-1+e&view=system&story=a-world-around-another-star&storyStep=1' && await page.locator('.sibling-rail button').count() === 7 && await page.locator('.world-intro > p').textContent().then((text) => text?.includes('phases illustrative') && text?.includes('not an observed flyby')) && await sameScene());
  await noOverflow(page, `${label} world-story system`);
  await geometryCheck('system');
  if (staticMode) await checkStaticSystemStoryClearance(page, label);
  await capture('system');

  await activate(page.getByRole('button', { name: 'Approach TRAPPIST-1 e' }));
  await wait('planet');
  check(`${label}: portrait moment retains archive evidence beside explicitly imagined art`, new URL(page.url()).search === '?planet=TRAPPIST-1+e&view=planet&story=a-world-around-another-star&storyStep=2&az=0.000&el=0.080' && await page.locator('.wonder-panel').isVisible() && await page.locator('.world-intro > p').textContent().then((text) => text?.includes('measured and derived evidence') && text?.includes('not an observed surface')) && await page.getByText(/Illustrative terrain · seed/).isVisible() && await sameScene());
  if (staticMode) check(`${label}: portrait encounter retains its equivalent still reconstruction`, await page.locator('.static-planet').isVisible() && await sameScene());
  if (label.includes('reduced-motion')) check(`${label}: portrait encounter removes animation and timed transitions`, await sameScene() && await page.locator('.story-controls').evaluate((element) => getComputedStyle(element).animationName === 'none') && await page.locator('.journey-wipe').evaluate((element) => getComputedStyle(element).display === 'none'));
  await noOverflow(page, `${label} world-story portrait`);
  await geometryCheck('planet');
  const portraitClearance = await page.evaluate(() => {
    const box = (selector) => {
      const rect = document.querySelector(selector).getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right };
    };
    return { guide: box('.wonder-panel'), controls: box('.story-controls'), viewportWidth: innerWidth, viewportHeight: innerHeight };
  });
  check(`${label}: portrait field guide stays inside the viewport and clears every story control`, portraitClearance.guide.bottom <= portraitClearance.controls.top + 1 && portraitClearance.guide.top >= 0 && portraitClearance.controls.bottom <= portraitClearance.viewportHeight && portraitClearance.guide.left >= 0 && portraitClearance.guide.right <= portraitClearance.viewportWidth, portraitClearance);
  await capture('portrait');
  await exerciseEarthComparison(page, label, { staticMode, mobile, capturePrefix });

  const shareTrigger = page.getByRole('button', { name: 'Share this moment' });
  await activate(shareTrigger);
  await page.getByRole('dialog', { name: 'Share this perspective.' }).waitFor();
  await page.locator('.story-share-dialog').evaluate(async (dialog) => { await Promise.all(dialog.getAnimations().map((animation) => animation.finished)); });
  const shareInput = page.locator('#story-exact-link');
  const sharedUrl = await shareInput.inputValue();
  check(`${label}: portrait Share preserves exact world, story, and camera state`, sharedUrl === page.url() && sharedUrl.includes('storyStep=2') && sharedUrl.includes('az=0.000&el=0.080') && !sharedUrl.includes('share=') && await page.locator('.story-share-preview').textContent().then((text) => text?.includes('not an observed surface')) && await sameScene());
  await page.keyboard.press('Shift+Tab');
  check(`${label}: world-story Share contains reverse keyboard focus`, await page.evaluate(() => document.querySelector('.story-share-dialog')?.contains(document.activeElement) && document.activeElement?.textContent?.includes('Copy exact story link')));
  if (mobile) {
    check(`${label}: mobile world-story Share keeps its link and copy action tappable`, await shareInput.evaluate((element) => element.getBoundingClientRect().height >= 44) && await page.getByRole('button', { name: 'Copy exact story link' }).evaluate((element) => element.getBoundingClientRect().height >= 44));
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('Clipboard blocked for world-story validation')) } }));
    await activate(page.getByRole('button', { name: 'Copy exact story link' }));
    check(`${label}: blocked clipboard selects the exact portrait link for manual recovery`, await shareInput.evaluate((element) => document.activeElement === element && element.selectionStart === 0 && element.selectionEnd === element.value.length));
  } else if (label === 'desktop') {
    await page.getByRole('button', { name: 'Copy exact story link' }).click();
    check(`${label}: copied portrait link is the exact reopen URL`, await page.evaluate(() => navigator.clipboard.readText()) === sharedUrl);
  }
  await noOverflow(page, `${label} world-story Share`);
  await capture('share');
  await page.keyboard.press('Escape');
  check(`${label}: Escape closes world-story Share and restores its trigger`, await page.getByRole('dialog').count() === 0 && await shareTrigger.evaluate((element) => document.activeElement === element));

  await page.goto(sharedUrl, { waitUntil: 'networkidle' });
  await wait('planet');
  await rememberScene();
  check(`${label}: exact reopen restores the canonical TRAPPIST-1 e portrait moment`, page.url() === sharedUrl && await page.locator('.app').getAttribute('data-story-step') === '2' && await page.locator('.wonder-panel').isVisible() && await sameScene());
  await activate(page.getByRole('button', { name: 'Turn toward home' }));
  await wait('lookback');
  const finalUrl = page.url();
  check(`${label}: final encounter is a schematic archive-direction look-back, never an observed sky`, new URL(page.url()).search === '?planet=TRAPPIST-1+e&view=lookback&story=a-world-around-another-star&storyStep=3' && await page.locator('.home-marker').isVisible() && await page.locator('.lookback-copy > p').textContent().then((text) => text?.includes('Earth remains unresolved') && text?.includes('not an observed sky') && text?.includes('Published Earth–system distance')) && await sameScene());
  await noOverflow(page, `${label} world-story look-back`);
  await geometryCheck('lookback');
  await capture('lookback');

  await activate(page.getByRole('button', { name: 'Previous moment' }));
  await wait('planet');
  check(`${label}: Previous returns to the portrait without replacing the scene`, new URL(page.url()).searchParams.get('storyStep') === '2' && await page.locator('.wonder-panel').isVisible() && await sameScene());
  await activate(page.getByRole('button', { name: 'Moment 1: Seven worlds' }));
  await wait('system');
  check(`${label}: direct moment navigation restores the real seven-world system`, new URL(page.url()).searchParams.get('storyStep') === '1' && await page.locator('.sibling-rail button').count() === 7 && await sameScene());
  await activate(page.getByRole('button', { name: 'TRAPPIST-1 b. Archive orbit fields; illustrative phase.', exact: true }));
  await page.getByRole('button', { name: 'Back to nearby suns' }).waitFor();
  check(`${label}: ordinary sibling navigation exits without a contradictory canonical world`, !page.url().includes('story=') && page.url().includes('planet=TRAPPIST-1+b') && await page.getByRole('button', { name: 'Back to nearby suns' }).isVisible());

  await page.goto(sharedUrl, { waitUntil: 'networkidle' });
  await wait('planet');
  await activate(page.getByRole('button', { name: 'Evidence', exact: true }));
  await page.getByRole('dialog').waitFor();
  check(`${label}: entering Observatory exits the story and preserves the selected world’s evidence`, !page.url().includes('story=') && page.url().includes('mode=observatory') && await page.getByRole('dialog').isVisible());
  await exerciseHowDoWeKnow(page, label, { staticMode, mobile, capturePrefix });
  await page.keyboard.press('Escape');
  check(`${label}: closing Observatory retains the ordinary portrait`, await page.getByRole('dialog').count() === 0 && await page.locator('.app').getAttribute('data-story') === null && await page.getByRole('button', { name: 'Inspect the evidence' }).isVisible() && (!staticMode || await page.locator('.fallback-notice').isVisible()));

  await page.goto(finalUrl, { waitUntil: 'networkidle' });
  await wait('lookback');
  await activate(page.getByRole('button', { name: 'Leave the story' }));
  check(`${label}: Leave story retains ordinary look-back and its portrait route`, !page.url().includes('story=') && page.url().includes('view=lookback') && await page.getByRole('button', { name: 'Resume TRAPPIST-1 e' }).isVisible());
  await page.goto(finalUrl, { waitUntil: 'networkidle' });
  await wait('lookback');
  await activate(page.getByRole('button', { name: 'Return to Earth', exact: true }));
  await wait('earth');
  check(`${label}: final action returns home and clears story and remote destination`, !page.url().includes('story=') && !page.url().includes('planet=') && await page.getByRole('button', { name: 'Leave Earth' }).isVisible());

  await page.goto(`${base}/?planet=TRAPPIST-1+e&view=system&story=a-world-around-another-star&storyStep=2`, { waitUntil: 'networkidle' });
  await wait('system');
  check(`${label}: misplaced world-story state fails closed to the ordinary real system`, await page.locator('.app').getAttribute('data-story') === null && await page.getByRole('button', { name: 'Back to nearby suns' }).isVisible());
  await page.goto(`${base}/?view=atlas`, { waitUntil: 'networkidle' });
  await wait('atlas');
}

async function exerciseDiscoveryMap(page, label, { thorough = false, capturePrefix = null } = {}) {
  const trigger = page.getByRole('button', { name: 'Map discovery footprints', exact: true });
  const beforeUrl = page.url();
  check(`${label}: discovery points stay unmounted while the disclosure is closed`, await page.locator('.discovery-footprint-point').count() === 0 && await page.locator('.discovery-panel').count() === 0);
  await page.evaluate(() => {
    window.__discoveryCanvasReference = document.querySelector('.scene-canvas canvas');
    window.__discoveryStaticReference = document.querySelector('.static-atlas');
    window.__discoverySearchReference = document.querySelector('#world-search')?.value;
  });
  const requests = [];
  const requestListener = (request) => requests.push(request.url());
  page.on('request', requestListener);
  const openStarted = Date.now();
  await trigger.click();
  await page.locator('.discovery-figure[data-selection="all"][data-row-count="6473"]').waitFor();
  const openWallMs = Date.now() - openStarted;
  check(`${label}: opening mounts one point for every preserved planet row`, await page.locator('.discovery-footprint-point').count() === 6473 && await page.getByRole('dialog', { name: 'Discovery has a geography.' }).isVisible() && await page.locator('.discovery-map svg').getAttribute('data-coordinate-epoch') === 'UNSPECIFIED' && await page.locator('.discovery-map svg').getAttribute('data-coordinate-frame') === 'UNSPECIFIED');
  // getBoundingClientRect() includes the panel's entrance transform. Measure
  // target size and collision geometry only after that transform has finished.
  await page.locator('.discovery-panel').evaluate(async (panel) => {
    await Promise.all(panel.getAnimations().map((animation) => animation.finished));
  });

  let maxCoordinateError = 0;
  if (thorough) {
    const audit = await page.evaluate((expected) => {
      const nodes = [...document.querySelectorAll('.discovery-footprint-point')];
      let identityMismatch = null;
      let maxError = 0;
      expected.forEach((reference, index) => {
        const node = nodes[index];
        if (!node || node.getAttribute('data-planet-name') !== reference.planetName || node.getAttribute('data-disc-facility') !== reference.facility || Number(node.getAttribute('data-ra-deg')) !== reference.ra || Number(node.getAttribute('data-dec-deg')) !== reference.dec) {
          if (!identityMismatch) identityMismatch = { index, expected: reference.planetName, actual: node?.getAttribute('data-planet-name') ?? null };
          return;
        }
        maxError = Math.max(maxError, Math.abs(Number(node.getAttribute('cx')) - reference.x), Math.abs(Number(node.getAttribute('cy')) - reference.y));
      });
      return { nodeCount: nodes.length, identityMismatch, maxError };
    }, discoveryReference);
    maxCoordinateError = audit.maxError;
    check(`${label}: all 6,473 exact identities, facilities, source coordinates, and Hammer positions match independently`, audit.nodeCount === 6473 && !audit.identityMismatch && audit.maxError < 1e-9, audit);
    await page.keyboard.press('Shift+Tab');
    check(`${label}: native dialog focus remains contained in reverse keyboard order`, await page.evaluate(() => document.querySelector('.discovery-panel')?.contains(document.activeElement)));
  }

  const layout = await page.evaluate(() => {
    const rectangle = (element) => {
      const rect = element.getBoundingClientRect();
      return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height };
    };
    const panelElement = document.querySelector('.discovery-panel');
    const panel = rectangle(panelElement);
    const map = rectangle(document.querySelector('.discovery-map'));
    const title = rectangle(document.querySelector('.discovery-header h2'));
    const close = rectangle(document.querySelector('.discovery-header .icon-button'));
    const fallbackNotice = document.querySelector('.fallback-notice');
    const fallback = fallbackNotice ? rectangle(fallbackNotice) : null;
    const controls = [...document.querySelectorAll('.discovery-filters button')].map(rectangle);
    const overlapsTitle = Math.min(title.right, close.right) - Math.max(title.left, close.left) > 0.5 && Math.min(title.bottom, close.bottom) - Math.max(title.top, close.top) > 0.5;
    const overlapsFallback = Boolean(fallback && Math.min(title.right, fallback.right) - Math.max(title.left, fallback.left) > 0.5 && Math.min(title.bottom, fallback.bottom) - Math.max(title.top, fallback.top) > 0.5);
    return {
      viewport: { width: innerWidth, height: innerHeight },
      panel,
      map,
      close,
      fallback,
      controls,
      panelClientWidth: panelElement.clientWidth,
      panelScrollWidth: panelElement.scrollWidth,
      animationName: getComputedStyle(panelElement).animationName,
      mapAspect: map.width / map.height,
      mapInside: map.left >= panel.left && map.right <= panel.right && map.top >= 0 && map.bottom <= innerHeight + 1,
      closeInside: close.left >= panel.left && close.right <= panel.right && close.top >= panel.top && close.width >= 44 && close.height >= 44,
      controlsFit: controls.length === 4 && controls.every((control) => control.height >= 44 && control.left >= panel.left && control.right <= panel.right),
      overlapsTitle,
      overlapsFallback,
    };
  });
  check(`${label}: map, title, close, and four 44px filter controls stay bounded without collision`, layout.mapInside && layout.closeInside && layout.controlsFit && !layout.overlapsTitle && !layout.overlapsFallback && layout.panelScrollWidth <= layout.panelClientWidth + 1 && Math.abs(layout.mapAspect - 2) < 0.001, layout);
  await noOverflow(page, `${label} discovery map`);
  if (label.includes('reduced-motion')) check(`${label}: discovery disclosure has no CSS animation`, layout.animationName === 'none', layout.animationName);
  if (capturePrefix) await shot(page, `${capturePrefix}-all`);

  if (thorough) {
    const selectFacility = async (name, id, count, key = null) => {
      const button = page.locator('.discovery-filters').getByRole('button', { name, exact: true });
      if (key) { await button.focus(); await page.keyboard.press(key); } else await button.click();
      await page.locator(`.discovery-figure[data-selection="${id}"][data-row-count="${count}"]`).waitFor();
      check(`${label}: ${name} isolates exactly ${count} planet rows`, await page.locator('.discovery-footprint-point').count() === count && await button.getAttribute('aria-pressed') === 'true' && (id === 'all' || await page.locator('.discovery-footprint-point').evaluateAll((elements, facility) => elements.every((element) => element.getAttribute('data-facility') === facility), id)));
    };
    await selectFacility('Kepler', 'kepler', 2787);
    if (capturePrefix) await shot(page, `${capturePrefix}-kepler`);
    await selectFacility('K2', 'k2', 550, 'Enter');
    await selectFacility('TESS', 'tess', 1027, 'Space');
    await selectFacility('All discoveries', 'all', 6473, 'Enter');
    performance.discoveryFootprints = { openWallMs: Number(openWallMs.toFixed(1)), allRows: 6473, maxCoordinateError };
  }

  check(`${label}: disclosure interaction preserves the Atlas canvas/static scene, search, and exact URL`, page.url() === beforeUrl && await page.evaluate(() => {
    const canvas = window.__discoveryCanvasReference;
    const still = window.__discoveryStaticReference;
    return (!canvas || canvas === document.querySelector('.scene-canvas canvas')) && (!still || still === document.querySelector('.static-atlas')) && window.__discoverySearchReference === document.querySelector('#world-search')?.value && document.querySelector('.app')?.dataset.view === 'atlas';
  }));
  await page.keyboard.press('Escape');
  await page.locator('.discovery-panel').waitFor({ state: 'detached' });
  check(`${label}: Escape unmounts all points and restores trigger focus without changing the URL`, page.url() === beforeUrl && await page.locator('.discovery-footprint-point').count() === 0 && await trigger.evaluate((element) => document.activeElement === element));
  await trigger.click();
  await page.locator('.discovery-panel').waitFor();
  await page.locator('.discovery-header .icon-button').click();
  await page.locator('.discovery-panel').waitFor({ state: 'detached' });
  check(`${label}: close button unmounts all points and restores trigger focus`, page.url() === beforeUrl && await page.locator('.discovery-footprint-point').count() === 0 && await trigger.evaluate((element) => document.activeElement === element) && (!label.startsWith('no-WebGL') || await page.locator('.fallback-notice').isVisible()));
  if ((page.viewportSize()?.width ?? 0) > 640) {
    await trigger.click();
    await page.locator('.discovery-panel').waitFor();
    await page.locator('.discovery-backdrop').click({ position: { x: 4, y: 4 } });
    await page.locator('.discovery-panel').waitFor({ state: 'detached' });
    check(`${label}: backdrop dismissal unmounts all points and restores trigger focus`, page.url() === beforeUrl && await page.locator('.discovery-footprint-point').count() === 0 && await trigger.evaluate((element) => document.activeElement === element));
  }
  check(`${label}: discovery map adds no network dependency`, requests.length === 0, requests);
  page.off('request', requestListener);
}

async function staticCloseLayout(page, label) {
  const layout = await page.evaluate(() => {
    const box = (selector) => {
      const rect = document.querySelector(selector).getBoundingClientRect();
      return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height };
    };
    const overlaps = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
    const subjects = ['.static-solar-close-body', '.static-solar-close-caption'];
    const controls = ['.solar-copy', '.solar-time', '.scene-return', '.solar-worlds'];
    const boxes = Object.fromEntries([...subjects, ...controls].map((selector) => [selector, box(selector)]));
    const collisions = subjects.flatMap((subject) => controls.filter((control) => overlaps(boxes[subject], boxes[control])).map((control) => `${subject} × ${control}`));
    const inside = subjects.every((selector) => {
      const rect = boxes[selector];
      return rect.left >= 0 && rect.top >= 0 && rect.right <= window.innerWidth && rect.bottom <= window.innerHeight;
    });
    return { inside, collisions, boxes };
  });
  check(`${label}: static close-study body and caption stay in-frame and clear of controls`, layout.inside && layout.collisions.length === 0, layout);
}

// Deliberately scroll past a place boundary, letting the intent cue gather
// before the confirmed crossing navigates. The fire flips `data-boundary-state`
// to `ready` synchronously; stopping there matters because every further wheel
// tick would interrupt the arrival camera transition (direct manipulation
// intentionally cancels camera travel) and strand the camera off the fit pose.
// Arrival is witnessed by the React-committed `.app` data-view, not the slow
// diagnostic mirror. Returns what the gesture produced.
async function wheelTowardBoundary(page, deltaY, { onGathering = null, untilView = null, maxTicks = 16 } = {}) {
  const box = await page.locator('.scene-canvas').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  let sawGathering = false;
  let peakScore = 0;
  let gatheringCaptured = false;
  for (let i = 0; i < maxTicks; i += 1) {
    await page.mouse.wheel(0, deltaY);
    await page.waitForTimeout(130);
    const outcome = await page.evaluate((expectedView) => {
      const data = document.querySelector('.scene-canvas')?.dataset;
      if (data?.boundaryState === 'ready') return { stop: true };
      if (expectedView && document.querySelector('.app')?.dataset.view === expectedView) return { stop: true };
      return data?.boundaryState === 'gathering' ? { gathering: true, score: Number(data.boundaryScore ?? '0') } : null;
    }, untilView);
    if (outcome?.gathering) {
      sawGathering = true;
      peakScore = Math.max(peakScore, outcome.score);
      if (!gatheringCaptured && onGathering) {
        gatheringCaptured = true;
        await onGathering();
      }
      continue;
    }
    if (outcome?.stop) {
      const arrived = untilView
        ? await page.waitForFunction((view) => document.querySelector('.app')?.dataset.view === view, untilView, { timeout: 15_000 }).then(() => true).catch(() => false)
        : false;
      return { sawGathering, peakScore, arrived };
    }
  }
  return { sawGathering, peakScore, arrived: false };
}

// Deliberately pinch past a place boundary with real CDP touch input. A closing
// pinch (endSpan < startSpan) dollies the camera out; a spreading pinch dollies
// in — matching OrbitControls. Returns the actual contact row and what the
// gestures produced so mobile access is verified, not assumed.
async function pinchTowardBoundary(context, page, { startSpan, endSpan, steps = 6, untilView = null, maxGestures = 6, onGathering = null }) {
  const box = await page.locator('.scene-canvas').boundingBox();
  const cx = box.x + box.width / 2;
  const maxSpan = Math.max(startSpan, endSpan);
  // Both fingertips must land on bare canvas rather than overlay chrome. Scan
  // outward from the centre for a row that is canvas at every fingertip x.
  const cy = await page.evaluate(({ top, bottom, height, cx: centreX, span }) => {
    const isCanvas = (x, y) => document.elementFromPoint(x, y)?.tagName === 'CANVAS';
    const rows = [];
    for (let y = top + height / 2; y < bottom - 40; y += 24) rows.push(y);
    for (let y = top + height / 2 - 24; y > top + 40; y -= 24) rows.push(y);
    return rows.find((y) => isCanvas(centreX - span / 2, y) && isCanvas(centreX, y) && isCanvas(centreX + span / 2, y)) ?? null;
  }, { top: box.y, bottom: box.y + box.height, height: box.height, cx, span: maxSpan });
  if (cy === null) throw new Error('No bare-canvas pinch row inside the scene.');
  let sawGathering = false;
  let gatheringCaptured = false;
  const session = await context.newCDPSession(page);
  try {
    for (let gesture = 0; gesture < maxGestures; gesture += 1) {
      await session.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [
          { x: cx - startSpan / 2, y: cy, id: 1 },
          { x: cx + startSpan / 2, y: cy, id: 2 },
        ],
      });
      for (let step = 1; step <= steps; step += 1) {
        const span = startSpan + ((endSpan - startSpan) * step) / steps;
        await session.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [
            { x: cx - span / 2, y: cy, id: 1 },
            { x: cx + span / 2, y: cy, id: 2 },
          ],
        });
        await page.waitForTimeout(60);
        const outcome = await page.evaluate((expectedView) => {
          const data = document.querySelector('.scene-canvas')?.dataset;
          if (data?.boundaryState === 'ready') return { stop: true };
          if (expectedView && document.querySelector('.app')?.dataset.view === expectedView) return { stop: true };
          return data?.boundaryState === 'gathering' ? { gathering: true } : null;
        }, untilView);
        if (outcome?.gathering) {
          sawGathering = true;
          if (!gatheringCaptured && onGathering) {
            gatheringCaptured = true;
            await onGathering();
          }
        }
        if (outcome?.stop) {
          await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
          const arrived = untilView
            ? await page.waitForFunction((view) => document.querySelector('.app')?.dataset.view === view, untilView, { timeout: 15_000 }).then(() => true).catch(() => false)
            : false;
          return { sawGathering, arrived, row: cy };
        }
      }
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForTimeout(120);
    }
  } finally {
    await session.detach();
  }
  return { sawGathering, arrived: false, row: cy };
}

async function framingSnapshot(page) {
  return page.locator('.scene-canvas').evaluate((element) => {
    const data = element.dataset;
    const bounds = element.getBoundingClientRect();
    const [left, top, right, bottom] = data.safeFrame ? data.safeFrame.split(',').map(Number) : [0, 0, bounds.width, bounds.height];
    const pose = data.cameraPose.split(',').map(Number);
    const x = (left + right) / 2;
    const y = (top + bottom) / 2;
    return {
      width: bounds.width,
      height: bounds.height,
      fov: bounds.width < 700 ? 54 : 46,
      frame: { left, top, right, bottom },
      fitRadius: Number(data.fitRadius),
      fitDistance: Number(data.fitDistance),
      position: pose.slice(0, 3),
      target: pose.slice(3, 6),
      transitioning: data.cameraTransitioning,
      centerHit: document.elementFromPoint(bounds.left + x, bounds.top + y)?.tagName ?? null,
    };
  });
}

function framingCamera(snapshot) {
  const far = Number.isFinite(snapshot.fitDistance) ? Math.max(500, snapshot.fitDistance * 3.5) : 500;
  const camera = new THREE.PerspectiveCamera(snapshot.fov, snapshot.width / snapshot.height, 0.1, far);
  const { left, top, right, bottom } = snapshot.frame;
  camera.setViewOffset(snapshot.width, snapshot.height, snapshot.width / 2 - (left + right) / 2, snapshot.height / 2 - (top + bottom) / 2, snapshot.width, snapshot.height);
  camera.position.fromArray(snapshot.position);
  camera.lookAt(new THREE.Vector3().fromArray(snapshot.target));
  camera.updateMatrixWorld();
  return camera;
}

function projectedWorldPoint(snapshot, point) {
  const projected = new THREE.Vector3().fromArray(point).project(framingCamera(snapshot));
  return { x: (projected.x + 1) * snapshot.width / 2, y: (1 - projected.y) * snapshot.height / 2, z: projected.z };
}

async function projectedNamedPoint(page, diagnostic, name) {
  const [snapshot, positions] = await Promise.all([
    framingSnapshot(page),
    page.locator('.scene-canvas').evaluate((element, key) => JSON.parse(element.dataset[key] ?? '{}'), diagnostic),
  ]);
  if (!positions[name]) throw new Error(`Missing projected ${diagnostic} position for ${name}.`);
  return projectedWorldPoint(snapshot, positions[name]);
}

function sameCameraPose(before, after, tolerance = 0.0001) {
  return ['position', 'target'].every((key) => before[key].every((value, index) => Math.abs(value - after[key][index]) <= tolerance))
    && before.frame.left === after.frame.left && before.frame.top === after.frame.top && before.frame.right === after.frame.right && before.frame.bottom === after.frame.bottom;
}

async function wayfindingLayout(page, label, expectedState = null) {
  const state = await page.evaluate(() => {
    const scene = document.querySelector('.scene-canvas');
    const home = document.querySelector('.scene-home-cue');
    const range = document.querySelector('.scene-range-cue');
    const frameValues = scene.dataset.safeFrame.split(',').map(Number);
    const frame = { left: frameValues[0], top: frameValues[1], right: frameValues[2], bottom: frameValues[3] };
    const box = (element) => {
      const rect = element.getBoundingClientRect();
      return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height };
    };
    const overlaps = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
    const inside = (bounds) => bounds.left >= frame.left - 0.5 && bounds.top >= frame.top - 0.5 && bounds.right <= frame.right + 0.5 && bounds.bottom <= frame.bottom + 0.5;
    const homeBounds = box(home);
    const rangeBounds = box(range);
    const selectors = ['.app-header', '.expedition-copy', '.world-intro', '.solar-time', '.solar-worlds', '.system-actions', '.sibling-rail', '.system-fingerprint', '.scene-context', '.expedition-disclosure', '.scene-fit', '.scene-return'];
    const collisions = selectors.filter((selector) => {
      const element = document.querySelector(selector);
      return element && overlaps(homeBounds, box(element));
    });
    return {
      homeState: scene.dataset.homeCueState,
      homeTarget: scene.dataset.homeCueTarget,
      homeLabel: home.textContent,
      homeTitle: home.title,
      homeHidden: home.hidden,
      arrowHidden: home.querySelector('.scene-home-arrow').hidden,
      homeBounds,
      rangeBounds,
      rangeLabel: range.textContent,
      rangeRatio: Number(scene.dataset.displayRangeRatio),
      travel: scene.dataset.cameraTravel,
      homeInside: inside(homeBounds),
      rangeInside: inside(rangeBounds),
      homePointerEvents: getComputedStyle(home).pointerEvents,
      rangePointerEvents: getComputedStyle(range).pointerEvents,
      collisions,
      overlapsRange: overlaps(homeBounds, rangeBounds),
    };
  });
  check(`${label} keeps home and compressed-range cues inside the usable frame and clear of controls`, !state.homeHidden && state.homeInside && state.rangeInside && state.collisions.length === 0 && !state.overlapsRange && state.homePointerEvents === 'none' && state.rangePointerEvents === 'none' && (!expectedState || state.homeState === expectedState) && (expectedState !== 'offscreen' || !state.arrowHidden), state);
  return state;
}

async function hoverTarget(page, target, expectedKey, label) {
  await page.mouse.move(target.x, target.y);
  await page.waitForFunction((key) => document.querySelector('.scene-canvas')?.dataset.hoverKey === key, expectedKey, { timeout: 5000 });
  const state = await page.evaluate(() => {
    const tooltip = document.querySelector('.scene-object-tooltip');
    const bounds = tooltip.getBoundingClientRect();
    const overlaps = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
    const selectors = ['.app-header', '.expedition-copy', '.world-intro', '.solar-time', '.solar-worlds', '.system-actions', '.sibling-rail', '.system-fingerprint', '.gaia-time', '.gaia-inspector', '.scene-context', '.expedition-disclosure', '.scene-fit', '.scene-return', '.scene-home-cue', '.scene-range-cue'];
    const collisions = selectors.filter((selector) => {
      const element = document.querySelector(selector);
      if (!element) return false;
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && overlaps(bounds, rect);
    });
    return {
      tooltip: tooltip.textContent,
      hidden: tooltip.hidden,
      pointerEvents: getComputedStyle(tooltip).pointerEvents,
      bounds: { left: bounds.left, top: bounds.top, right: bounds.right, bottom: bounds.bottom },
      collisions,
      width: innerWidth,
      height: innerHeight,
      data: { ...document.querySelector('.scene-canvas').dataset },
    };
  });
  check(`${label} identifies the exact object with a legible, collision-free tooltip`, !state.hidden && state.pointerEvents === 'none' && state.collisions.length === 0 && state.bounds.left >= 0 && state.bounds.top >= 0 && state.bounds.right <= state.width && state.bounds.bottom <= state.height, { target, expectedKey, ...state });
  return state;
}

function projectedBounds(snapshot, points) {
  const camera = framingCamera(snapshot);
  const projected = points.map((point) => {
    const ndc = point.project(camera);
    return { x: (ndc.x + 1) * snapshot.width / 2, y: (1 - ndc.y) * snapshot.height / 2 };
  });
  return {
    left: Math.min(...projected.map((point) => point.x)),
    right: Math.max(...projected.map((point) => point.x)),
    top: Math.min(...projected.map((point) => point.y)),
    bottom: Math.max(...projected.map((point) => point.y)),
  };
}

function projectedSphere(snapshot, radius) {
  const points = [];
  for (let latitude = 0; latitude <= 18; latitude += 1) {
    const phi = latitude * Math.PI / 18;
    for (let longitude = 0; longitude < 36; longitude += 1) {
      const theta = longitude * Math.PI * 2 / 36;
      points.push(new THREE.Vector3(radius * Math.sin(phi) * Math.cos(theta), radius * Math.cos(phi), radius * Math.sin(phi) * Math.sin(theta)));
    }
  }
  return projectedBounds(snapshot, points);
}

function projectedOrbit(snapshot, radius) {
  return projectedBounds(snapshot, Array.from({ length: 361 }, (_, index) => {
    const angle = index * Math.PI / 180;
    return new THREE.Vector3(Math.cos(angle) * radius, 0, Math.sin(angle) * radius);
  }));
}

function insideFrame(bounds, frame, tolerance = 1) {
  return bounds.left >= frame.left - tolerance && bounds.right <= frame.right + tolerance && bounds.top >= frame.top - tolerance && bounds.bottom <= frame.bottom + tolerance;
}

async function stopServer(child) {
  if (!child?.pid) return;
  const rootPid = child.pid;
  const descendants = () => {
    try {
      const rows = execFileSync('ps', ['-eo', 'pid=,ppid='], { encoding: 'utf8' }).trim().split('\n').map((line) => line.trim().split(/\s+/).map(Number));
      const result = new Set();
      let changed = true;
      while (changed) {
        changed = false;
        for (const [pid, ppid] of rows) {
          if ((ppid === rootPid || result.has(ppid)) && !result.has(pid)) { result.add(pid); changed = true; }
        }
      }
      return [...result].reverse();
    } catch { return []; }
  };
  for (const pid of descendants()) { try { process.kill(pid, 'SIGTERM'); } catch { /* already stopped */ } }
  if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
  await Promise.race([
    new Promise((resolve) => child.once('exit', resolve)),
    new Promise((resolve) => setTimeout(resolve, 4000)),
  ]);
  for (const pid of descendants()) { try { process.kill(pid, 'SIGKILL'); } catch { /* already stopped */ } }
  if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
}

try {
  await mkdir(evidenceDir, { recursive: true });
  const serverArgs = ['node_modules/vite/bin/vite.js', ...(mode === 'preview' ? ['preview'] : []), '--host', '127.0.0.1', '--port', String(validationPort), '--strictPort'];
  server = spawn(process.execPath, serverArgs, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  let serverLog = '';
  server.stdout.on('data', (chunk) => { serverLog += chunk; });
  server.stderr.on('data', (chunk) => { serverLog += chunk; });
  let listening = false;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (server.exitCode !== null) throw new Error(`Vite exited before validation: ${serverLog}`);
    try { const response = await fetch(base); if (response.ok) { listening = true; break; } } catch { /* wait for startup */ }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  check('local validation server starts on requested host and port', listening, listening ? base : serverLog);
  if (!listening) throw new Error('No local validation server.');

  browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'] });
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await desktop.newPage();
  watch(page, 'desktop');
  await page.addInitScript(() => {
    window.__validationHistory = { replace: 0, push: 0 };
    const replace = history.replaceState.bind(history);
    const push = history.pushState.bind(history);
    history.replaceState = (...args) => { window.__validationHistory.replace += 1; return replace(...args); };
    history.pushState = (...args) => { window.__validationHistory.push += 1; return push(...args); };
  });
  const mainCatalogueRequests = observeCatalogueRequests(page);
  await page.goto(base, { waitUntil: 'networkidle' });
  await ready(page, 'earth');
  check('cold start opens Earth with a You Are Here frame', await page.locator('.earth-copy').isVisible() && await page.getByText(/You are here \/ Earth/i).isVisible());
  check('cold Earth makes zero NASA catalogue requests', catalogueRequestTotal(mainCatalogueRequests()) === 0, mainCatalogueRequests());
  const earthFraming = await framingSnapshot(page);
  const earthBounds = projectedSphere(earthFraming, 2.055);
  check('desktop Earth fits the actual globe inside its unobscured safe frame', insideFrame(earthBounds, earthFraming.frame) && earthFraming.centerHit === 'CANVAS', { ...earthFraming, globe: earthBounds });
  const earthBeforeZoom = earthFraming.position;
  await page.evaluate(() => { window.__earthFramingCanvas = document.querySelector('.scene-canvas canvas'); });
  await page.mouse.move((earthFraming.frame.left + earthFraming.frame.right) / 2, (earthFraming.frame.top + earthFraming.frame.bottom) / 2);
  await page.mouse.wheel(0, 360);
  await page.waitForTimeout(400);
  const earthZoomed = await framingSnapshot(page);
  check('Earth wheel zoom leaves the fixed-distance lock without rebuilding the canvas', Math.hypot(...earthZoomed.position) > Math.hypot(...earthBeforeZoom) && await page.evaluate(() => window.__earthFramingCanvas === document.querySelector('.scene-canvas canvas')), { before: earthBeforeZoom, after: earthZoomed.position });
  await page.getByRole('button', { name: 'Fit Earth' }).click();
  await page.waitForTimeout(1800);
  const earthFitted = await framingSnapshot(page);
  check('Fit Earth restores the fitted whole-place pose after zoom', Math.abs(Math.hypot(...earthFitted.position) - earthFitted.fitDistance) < 0.001 && earthFitted.transitioning === 'false', earthFitted);
  await noOverflow(page, 'desktop Earth');
  await shot(page, 'desktop-earth');
  // Gate D: deliberate outward boundary travel from Earth gathers a cue, then crosses.
  await page.evaluate(() => { window.__boundaryEarthCanvas = document.querySelector('.scene-canvas canvas'); });
  const earthBoundaryLayout = { collisions: [], inside: false };
  const earthBoundary = await wheelTowardBoundary(page, 240, {
    untilView: 'solar',
    onGathering: async () => {
      const layout = await page.evaluate(() => {
        const cue = document.querySelector('.scene-boundary-cue');
        const rect = cue.getBoundingClientRect();
        const overlaps = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
        const obstacles = [...document.querySelectorAll('.journey-position, .scene-range-cue, .scene-home-cue, .earth-copy, .scene-return')].filter((element) => !element.hidden).map((element) => element.getBoundingClientRect());
        return {
          inside: rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight,
          collisions: obstacles.filter((other) => overlaps(rect, other)).map((other) => `${Math.round(other.left)},${Math.round(other.top)}`),
          visible: !cue.hidden,
        };
      });
      earthBoundaryLayout.inside = layout.inside;
      earthBoundaryLayout.collisions = layout.collisions;
      earthBoundaryLayout.visible = layout.visible;
      await shot(page, 'desktop-earth-boundary-cue');
    },
  });
  check('Earth outward boundary scroll gathers an in-frame travel cue before any navigation', earthBoundary.sawGathering && earthBoundaryLayout.visible && earthBoundaryLayout.inside && earthBoundaryLayout.collisions.length === 0, { ...earthBoundary, ...earthBoundaryLayout });
  check('deliberate continued outward scroll travels from Earth to the Solar System on the same canvas', earthBoundary.arrived && await page.evaluate(() => window.__boundaryEarthCanvas === document.querySelector('.scene-canvas canvas')), earthBoundary);
  await ready(page, 'solar');
  check('boundary state resets after the crossing', await page.locator('.scene-canvas').getAttribute('data-boundary-state') === 'idle');
  await page.getByRole('button', { name: 'Back to Earth' }).click();
  await ready(page, 'earth');
  const incidental = await wheelTowardBoundary(page, 240, { maxTicks: 2 });
  await page.waitForTimeout(3600);
  check('incidental outward ticks decay without navigating away from Earth', incidental.sawGathering && (await page.evaluate(() => window.__OTHER_WORLDS__?.view)) === 'earth' && (await page.locator('.scene-canvas').getAttribute('data-boundary-state')) === 'idle', incidental);
  const gathered = await wheelTowardBoundary(page, 240, { maxTicks: 3 });
  await page.mouse.wheel(0, -240);
  await page.waitForTimeout(200);
  check('an explicit inward retreat cancels a gathered outward crossing', gathered.sawGathering && (await page.locator('.scene-canvas').getAttribute('data-boundary-state')) === 'idle' && (await page.evaluate(() => window.__OTHER_WORLDS__?.view)) === 'earth', gathered);
  await page.getByRole('button', { name: 'Fit Earth' }).click();
  await page.waitForTimeout(1800);
  performance.earth = await page.evaluate(() => ({ ...window.__OTHER_WORLDS__, resources: performance.getEntriesByType('resource').length, transferBytes: performance.getEntriesByType('resource').reduce((sum, entry) => sum + (entry.transferSize || 0), 0) }));
  check('Earth opens without an unsolicited live-style satellite tracker', await page.locator('.iss-expedition').count() === 0 && !page.url().includes('iss='));
  // A wheel can precede the next two-second diagnostic sample. Compare only a settled post-Fit camera.
  await page.evaluate(() => { window.__earthIssSettleReference = null; });
  await page.waitForFunction(() => {
    const current = window.__OTHER_WORLDS__?.camera;
    if (!current) return false;
    const previous = window.__earthIssSettleReference;
    window.__earthIssSettleReference = { ...current };
    return previous && Object.keys(previous).every((key) => Math.abs(current[key] - previous[key]) < 0.0001);
  }, null, { polling: 2100, timeout: 15000 });
  const cameraBeforeIss = await page.evaluate(() => ({ ...window.__OTHER_WORLDS__.camera }));
  await page.evaluate(() => { window.__issValidationCanvas = document.querySelector('.scene-canvas canvas'); });
  await page.getByRole('button', { name: 'Meet the ISS' }).click();
  await page.waitForFunction((epoch) => document.querySelector('.scene-canvas')?.dataset.issEpoch === epoch, iss.selection.defaultEpoch);
  await ready(page, 'earth');
  check('ISS expedition opens at the preserved source epoch with its actual source credit', await page.locator('.iss-selected-time time').getAttribute('datetime') === iss.selection.defaultEpoch && page.url().includes(`iss=${encodeURIComponent(iss.selection.defaultEpoch)}`) && await page.getByRole('link', { name: 'CT / OMM' }).getAttribute('href') === iss.source.requestUrl);
  const issInitial = await page.evaluate(() => ({
    actual: document.querySelector('.scene-canvas')?.dataset.issTemeKm?.split(',').map(Number) ?? [],
    sameCanvas: window.__issValidationCanvas === document.querySelector('.scene-canvas canvas'),
    camera: { ...window.__OTHER_WORLDS__.camera },
  }));
  check('ISS marker matches independently propagated TEME kilometres without resetting canvas or camera', issVectorAt(iss.selection.defaultEpoch).every((value, index) => Math.abs(value - issInitial.actual[index]) < 0.0000001) && issInitial.sameCanvas && Object.keys(cameraBeforeIss).every((key) => Math.abs(issInitial.camera[key] - cameraBeforeIss[key]) < 0.000001), { expected: issVectorAt(iss.selection.defaultEpoch), before: cameraBeforeIss, ...issInitial });
  await page.getByRole('button', { name: 'Next 10 minutes' }).click();
  await page.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.issEpoch === '2026-11-27T09:39:25.185Z');
  await ready(page, 'earth');
  const issStepped = await page.evaluate(() => ({
    actual: document.querySelector('.scene-canvas')?.dataset.issTemeKm?.split(',').map(Number) ?? [],
    sameCanvas: window.__issValidationCanvas === document.querySelector('.scene-canvas canvas'),
    camera: { ...window.__OTHER_WORLDS__.camera },
  }));
  check('ISS ten-minute step updates exact-link state and derived TEME geometry in the existing scene', page.url().includes('iss=2026-11-27T09%3A39%3A25.185Z') && issVectorAt('2026-11-27T09:39:25.185Z').every((value, index) => Math.abs(value - issStepped.actual[index]) < 0.0000001) && issStepped.sameCanvas && Object.keys(cameraBeforeIss).every((key) => Math.abs(issStepped.camera[key] - cameraBeforeIss[key]) < 0.000001), { expected: issVectorAt('2026-11-27T09:39:25.185Z'), before: cameraBeforeIss, ...issStepped });
  await noOverflow(page, 'desktop ISS expedition');
  await shot(page, 'desktop-earth-iss');
  const selectedIssUrl = page.url();
  await page.reload({ waitUntil: 'networkidle' });
  await ready(page, 'earth');
  check('ISS exact-link reload restores the open expedition and selected millisecond', page.url() === selectedIssUrl && await page.locator('.iss-selected-time time').getAttribute('datetime') === '2026-11-27T09:39:25.185Z' && await page.evaluate(() => window.__OTHER_WORLDS__?.issEpoch === '2026-11-27T09:39:25.185Z'));
  check('cold ISS exact-link reload makes zero NASA catalogue requests', catalogueRequestTotal(mainCatalogueRequests()) === 0, mainCatalogueRequests());
  await page.getByText('Orbit, staleness & scale', { exact: true }).click();
  check('ISS source audit exposes exact epoch, historical age, no live refresh, and no invented accuracy bound', await page.getByText('2026-11-27T09:29:25.185696Z', { exact: true }).isVisible() && await page.getByText(/9 h 52 min old when preserved/).isVisible() && await page.getByText(/not an accuracy guarantee/).isVisible() && await page.getByText(/No live position, runtime refresh/).isVisible());
  await shot(page, 'desktop-earth-iss-method');
  await page.getByText('Orbit, staleness & scale', { exact: true }).click();
  performance.iss = await page.evaluate(() => ({ ...window.__OTHER_WORLDS__ }));
  await page.getByRole('button', { name: 'Reset to ISS source epoch' }).click();
  await page.waitForFunction((epoch) => document.querySelector('.scene-canvas')?.dataset.issEpoch === epoch, iss.selection.defaultEpoch);
  check('ISS reset restores the source epoch and disables redundant reset', await page.getByRole('button', { name: 'Reset to ISS source epoch' }).isDisabled() && page.url().includes(`iss=${encodeURIComponent(iss.selection.defaultEpoch)}`));
  await page.getByRole('button', { name: 'Close ISS expedition' }).click();
  check('closing the ISS expedition removes its marker and URL state without leaving Earth', await page.locator('.iss-expedition').count() === 0 && !page.url().includes('iss=') && await page.evaluate(() => window.__OTHER_WORLDS__?.view === 'earth' && !document.querySelector('.scene-canvas')?.dataset.issEpoch));

  const cameraBeforeMoon = await page.evaluate(() => ({ ...window.__OTHER_WORLDS__.camera }));
  await page.evaluate(() => { window.__moonValidationCanvas = document.querySelector('.scene-canvas canvas'); });
  await page.getByRole('button', { name: 'Meet the Moon' }).click();
  await page.waitForFunction((epoch) => document.querySelector('.scene-canvas')?.dataset.moonEpoch === epoch, moon.selection.defaultEpoch);
  await ready(page, 'earth');
  check('Moon expedition opens at its preserved reference epoch with pinned ephemeris credit', await page.locator('.moon-expedition .iss-selected-time time').getAttribute('datetime') === moon.selection.defaultEpoch && page.url().includes(`moon=${encodeURIComponent(moon.selection.defaultEpoch)}`) && !page.url().includes('iss=') && await page.getByRole('link', { name: 'AE / 2.1.19' }).getAttribute('href') === moon.source.url);
  check('Moon marker matches independent EQJ/ECL vectors without resetting canvas or camera', await page.evaluate(({ expected, before }) => {
    const container = document.querySelector('.scene-canvas');
    const eqj = container?.dataset.moonEqjAu?.split(',').map(Number) ?? [];
    const ecliptic = container?.dataset.moonEclAu?.split(',').map(Number) ?? [];
    const camera = window.__OTHER_WORLDS__.camera;
    return expected.eqj.every((value, index) => Math.abs(value - eqj[index]) < 0.000000000001) && expected.ecliptic.every((value, index) => Math.abs(value - ecliptic[index]) < 0.000000000001) && window.__moonValidationCanvas === document.querySelector('.scene-canvas canvas') && Object.keys(before).every((key) => Math.abs(camera[key] - before[key]) < 0.000001);
  }, { expected: moonVectorAt(moon.selection.defaultEpoch), before: cameraBeforeMoon }));
  await page.getByRole('button', { name: 'Next 3 hours' }).click();
  await page.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.moonEpoch === '2026-12-18T03:00:00.000Z');
  await ready(page, 'earth');
  check('Moon three-hour step updates exact-link state and derived geometry in the existing scene', page.url().includes('moon=2026-12-18T03%3A00%3A00.000Z') && await page.evaluate(({ expected, before }) => {
    const actual = document.querySelector('.scene-canvas')?.dataset.moonEqjAu?.split(',').map(Number) ?? [];
    const camera = window.__OTHER_WORLDS__.camera;
    return expected.eqj.every((value, index) => Math.abs(value - actual[index]) < 0.000000000001) && window.__moonValidationCanvas === document.querySelector('.scene-canvas canvas') && Object.keys(before).every((key) => Math.abs(camera[key] - before[key]) < 0.000001);
  }, { expected: moonVectorAt('2026-12-18T03:00:00.000Z'), before: cameraBeforeMoon }));
  await noOverflow(page, 'desktop Moon expedition');
  await shot(page, 'desktop-earth-moon');
  const selectedMoonUrl = page.url();
  await page.reload({ waitUntil: 'networkidle' });
  await ready(page, 'earth');
  check('Moon exact-link reload restores the open expedition and selected instant', page.url() === selectedMoonUrl && await page.locator('.moon-expedition .iss-selected-time time').getAttribute('datetime') === '2026-12-18T03:00:00.000Z' && await page.evaluate(() => window.__OTHER_WORLDS__?.moonEpoch === '2026-12-18T03:00:00.000Z'));
  check('cold Moon exact-link reload makes zero NASA catalogue requests', catalogueRequestTotal(mainCatalogueRequests()) === 0, mainCatalogueRequests());
  await page.getByText('Ephemeris, time & scale', { exact: true }).click();
  check('Moon source audit exposes reference epoch, time scales, display compression, and scientific limits', await page.getByText('2026-12-18T00:00:00.000Z', { exact: true }).isVisible() && await page.getByText(/UT1 ≈ UTC/).isVisible() && await page.getByText(/not an accuracy guarantee/).isVisible() && await page.getByText(/not an observed surface portrait or calculated phase/).isVisible());
  await shot(page, 'desktop-earth-moon-method');
  await page.getByText('Ephemeris, time & scale', { exact: true }).click();
  performance.moon = await page.evaluate(() => ({ ...window.__OTHER_WORLDS__ }));
  await page.getByRole('button', { name: 'Reset to Moon reference epoch' }).click();
  await page.waitForFunction((epoch) => document.querySelector('.scene-canvas')?.dataset.moonEpoch === epoch, moon.selection.defaultEpoch);
  check('Moon reset restores the reference epoch and disables redundant reset', await page.getByRole('button', { name: 'Reset to Moon reference epoch' }).isDisabled() && page.url().includes(`moon=${encodeURIComponent(moon.selection.defaultEpoch)}`));
  await page.getByRole('button', { name: 'Close Moon expedition' }).click();
  check('closing the Moon expedition removes its marker and URL state without leaving Earth', await page.locator('.moon-expedition').count() === 0 && !page.url().includes('moon=') && await page.evaluate(() => window.__OTHER_WORLDS__?.view === 'earth' && !document.querySelector('.scene-canvas')?.dataset.moonEpoch));
  // The exact-link reload intentionally replaced the canvas; capture the current persistent canvas before departure.
  await page.evaluate(() => { window.__moonValidationCanvas = document.querySelector('.scene-canvas canvas'); });

  await page.getByRole('button', { name: 'Leave Earth' }).click();
  // Scene construction can delay Playwright's click resolution by more than a
  // second under software rendering. Synchronize on the actual transition;
  // an additional fixed delay can sample only after the 1.5 s travel ends.
  await page.waitForFunction(() => document.querySelector('.app')?.dataset.view === 'solar' && document.querySelector('.scene-canvas')?.dataset.cameraTransitioning === 'true', null, { timeout: 5000 });
  const liveDeparture = await framingSnapshot(page);
  await page.mouse.move((liveDeparture.frame.left + liveDeparture.frame.right) / 2, (liveDeparture.frame.top + liveDeparture.frame.bottom) / 2);
  await page.mouse.wheel(0, 360);
  await page.waitForTimeout(250);
  const interruptedDeparture = await framingSnapshot(page);
  check('wheel input interrupts camera travel from the live pose on the same canvas', liveDeparture.transitioning === 'true' && interruptedDeparture.transitioning === 'false' && Math.hypot(...interruptedDeparture.position) > Math.hypot(...liveDeparture.position) && await page.evaluate(() => window.__moonValidationCanvas === document.querySelector('.scene-canvas canvas')), { live: liveDeparture, interrupted: interruptedDeparture });
  await page.getByRole('button', { name: 'Fit Solar System' }).click();
  await page.waitForTimeout(1800);
  await ready(page, 'solar');
  const solarFraming = await framingSnapshot(page);
  const solarOuterOrbit = projectedOrbit(solarFraming, solarFraming.fitRadius - 1.2);
  check('Solar Fit contains the complete outer display orbit inside the usable frame', insideFrame(solarOuterOrbit, solarFraming.frame) && solarFraming.centerHit === 'CANVAS' && Math.abs(Math.hypot(...solarFraming.position) - solarFraming.fitDistance) < 0.001, { ...solarFraming, orbit: solarOuterOrbit });
  check('Solar System opens eight modelled planets at the preserved explicit epoch', await page.locator('.solar-worlds li').count() === 8 && await page.locator('.solar-time time').getAttribute('datetime') === '2026-11-26T00:00:00.000Z');
  check('Solar System credits the pinned ephemeris rather than the exoplanet snapshot', await page.getByRole('link', { name: 'AE / 2.1.19' }).getAttribute('href') === 'https://github.com/cosinekitty/astronomy/tree/master/source/js');
  await noOverflow(page, 'desktop Solar System');
  await shot(page, 'desktop-solar');
  const solarHoverTarget = await projectedNamedPoint(page, 'solarBodyPositions', 'Earth');
  const solarHover = await hoverTarget(page, solarHoverTarget, 'solar:Earth', 'Solar Earth');
  check('Solar hover retains measured-frame distance, selected-epoch provenance, and home identity', solarHover.tooltip.includes('You are here') && solarHover.tooltip.includes('au heliocentric') && solarHover.tooltip.includes('derived selected-epoch model'), solarHover.tooltip);
  const beforeHoverBurst = Number(solarHover.data.raycastCount);
  const hoverBurst = await page.evaluate(async ({ x, y }) => {
    const canvas = document.querySelector('.scene-canvas canvas');
    for (let index = 0; index < 24; index += 1) canvas.dispatchEvent(new PointerEvent('pointermove', { clientX: x + (index % 2) * 0.1, clientY: y, pointerId: 1, pointerType: 'mouse', bubbles: true }));
    const before = Number(document.querySelector('.scene-canvas').dataset.raycastCount);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const data = document.querySelector('.scene-canvas').dataset;
    return { before, after: Number(data.raycastCount), hoverAfter: Number(data.hoverRaycastCount), frame: Number(data.lastRaycastFrame) };
  }, solarHoverTarget);
  check('24 same-task pointer events cause at most one additional render-frame raycast', hoverBurst.before === beforeHoverBurst && hoverBurst.after - hoverBurst.before <= 1 && hoverBurst.hoverAfter - beforeHoverBurst <= 1, { beforeHoverBurst, ...hoverBurst });
  performance.hoverPicking = { pointerEvents: 24, raycastsBeforeBurst: beforeHoverBurst, ...hoverBurst };
  const solarEarthItem = page.locator('.solar-worlds [data-solar-body="Earth"]');
  await solarEarthItem.focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  check('Solar Earth has an exact keyboard-focus equivalent with visible focus and honest provenance', await solarEarthItem.evaluate((element) => document.activeElement === element && element.matches(':focus-visible') && getComputedStyle(element).outlineStyle !== 'none' && element.getAttribute('aria-label')?.includes('You are here') && element.getAttribute('aria-label')?.includes('Derived selected-epoch model')));
  await solarEarthItem.hover();
  await page.waitForFunction(() => document.querySelector('.scene-object-tooltip')?.hidden);
  check('leaving the canvas for a DOM alternative clears hover without losing keyboard identity', await page.locator('.scene-canvas').evaluate((element) => !element.dataset.hoverKey && !element.dataset.hoverSourceId) && await solarEarthItem.evaluate((element) => document.activeElement === element && element.matches(':focus-visible')));
  await hoverTarget(page, solarHoverTarget, 'solar:Earth', 'Restored Solar Earth');
  await shot(page, 'desktop-solar-hover');
  await page.mouse.move(0, 0);
  await page.waitForFunction(() => document.querySelector('.scene-object-tooltip')?.hidden);

  await page.evaluate(() => {
    window.__solarValidationCanvas = document.querySelector('.scene-canvas canvas');
    window.__solarApproachCanvas = document.querySelector('.scene-canvas canvas');
  });
  const beforeKeyboardApproach = await framingSnapshot(page);
  const wholeSolarRange = Number(await page.locator('.scene-canvas').getAttribute('data-display-range-ratio'));
  await solarEarthItem.focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.solarApproachBody === 'Earth');
  await page.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.cameraTravel === 'approaching', null, { timeout: 2500 });
  check('Solar close study visibly reports approaching rather than physical travel speed', await page.locator('.scene-range-cue > span').textContent() === 'Approaching · 0.99× whole-place display range' || (await page.locator('.scene-range-cue > span').textContent())?.startsWith('Approaching ·'));
  await ready(page, 'solar');
  const keyboardApproach = await framingSnapshot(page);
  const keyboardEarth = await page.locator('.scene-canvas').evaluate((element) => JSON.parse(element.dataset.solarBodyPositions).Earth);
  const keyboardRangeLabel = await page.locator('.scene-range-cue > span').textContent();
  check('keyboard Enter approaches Earth on the same canvas and centres the retained display position', keyboardEarth.every((value, index) => Math.abs(value - keyboardApproach.target[index]) < 0.000001) && await page.evaluate(() => window.__solarApproachCanvas === document.querySelector('.scene-canvas canvas')) && await solarEarthItem.getAttribute('aria-pressed') === 'true' && keyboardApproach.transitioning === 'false', { before: beforeKeyboardApproach, after: keyboardApproach, earth: keyboardEarth });
  check('Solar approach decreases only the relative display range and retains independently derived Earth distance', Number(await page.locator('.scene-canvas').getAttribute('data-display-range-ratio')) < wholeSolarRange * 0.35 && !/\b(?:km|au|pc)\b/i.test(keyboardRangeLabel ?? '') && Math.abs(Number(await page.locator('.scene-canvas').getAttribute('data-home-distance-au')) - HelioVector(Body.Earth, new Date('2026-11-26T00:00:00.000Z')).Length()) < 1e-12, { wholeSolarRange, approached: await page.locator('.scene-canvas').getAttribute('data-display-range-ratio'), keyboardRangeLabel });
  check('Solar close study hides the whole-system Earth locator instead of presenting it as planetary rings', await page.locator('.scene-canvas').getAttribute('data-solar-earth-locator') === 'hidden-close-study');
  await wayfindingLayout(page, 'desktop Solar Earth close study', 'onscreen');
  await shot(page, 'desktop-solar-approach-earth');

  const beforeApproachEpoch = await framingSnapshot(page);
  const earthBeforeApproachEpoch = keyboardEarth;
  await page.getByRole('button', { name: 'Next day', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.solarEpoch === '2026-11-27T00:00:00.000Z');
  await ready(page, 'solar');
  const afterApproachEpoch = await framingSnapshot(page);
  const earthAfterApproachEpoch = await page.locator('.scene-canvas').evaluate((element) => JSON.parse(element.dataset.solarBodyPositions).Earth);
  const earthDelta = earthAfterApproachEpoch.map((value, index) => value - earthBeforeApproachEpoch[index]);
  check('epoch stepping translates the approached camera and target by the selected body’s derived displacement', beforeApproachEpoch.position.every((value, index) => Math.abs(afterApproachEpoch.position[index] - value - earthDelta[index]) < 0.000001) && beforeApproachEpoch.target.every((value, index) => Math.abs(afterApproachEpoch.target[index] - value - earthDelta[index]) < 0.000001) && earthAfterApproachEpoch.every((value, index) => Math.abs(afterApproachEpoch.target[index] - value) < 0.000001) && await page.evaluate(() => window.__solarApproachCanvas === document.querySelector('.scene-canvas canvas')), { before: beforeApproachEpoch, after: afterApproachEpoch, earthBeforeApproachEpoch, earthAfterApproachEpoch, earthDelta });
  await shot(page, 'desktop-solar-approach-next-day');
  await page.getByRole('button', { name: /Return to whole Solar System/ }).click();
  await page.waitForFunction(() => !document.querySelector('.scene-canvas')?.dataset.solarApproachBody && document.querySelector('.scene-canvas')?.dataset.cameraTransitioning === 'false');
  await ready(page, 'solar');
  const returnedKeyboardApproach = await framingSnapshot(page);
  check('return restores the exact pre-approach camera, target, safe projection, and whole-system Earth locator on the same canvas', sameCameraPose(beforeKeyboardApproach, returnedKeyboardApproach, 0.00001) && await page.locator('.scene-canvas').getAttribute('data-solar-earth-locator') === 'visible' && await page.evaluate(() => window.__solarApproachCanvas === document.querySelector('.scene-canvas canvas')) && await page.locator('.scene-return').count() === 0, { before: beforeKeyboardApproach, after: returnedKeyboardApproach, locator: await page.locator('.scene-canvas').getAttribute('data-solar-earth-locator') });
  await shot(page, 'desktop-solar-returned');

  const sunClickTarget = projectedWorldPoint(returnedKeyboardApproach, [0, 0, 0]);
  await page.mouse.click(sunClickTarget.x, sunClickTarget.y);
  await page.waitForTimeout(300);
  check('the already-large Solar origin remains non-actionable from actual canvas picking', await page.locator('.scene-canvas').evaluate((element) => !element.dataset.solarApproachBody) && await page.locator('.scene-return').count() === 0, sunClickTarget);
  const beforeCanvasApproach = await framingSnapshot(page);
  const earthCanvasTarget = await projectedNamedPoint(page, 'solarBodyPositions', 'Earth');
  await page.mouse.click(earthCanvasTarget.x, earthCanvasTarget.y);
  await page.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.solarApproachBody === 'Earth');
  await ready(page, 'solar');
  check('actual canvas picking approaches Earth without replacing the renderer', await page.evaluate(() => window.__solarApproachCanvas === document.querySelector('.scene-canvas canvas')) && await solarEarthItem.getAttribute('aria-pressed') === 'true', earthCanvasTarget);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.scene-canvas')?.dataset.solarApproachBody);
  await ready(page, 'solar');
  const escapedCanvasApproach = await framingSnapshot(page);
  check('Escape reverses canvas approach to its live pre-approach pose', sameCameraPose(beforeCanvasApproach, escapedCanvasApproach, 0.00001) && await page.evaluate(() => window.__solarApproachCanvas === document.querySelector('.scene-canvas canvas')), { before: beforeCanvasApproach, after: escapedCanvasApproach });
  await page.getByRole('button', { name: 'Reset to reference epoch' }).click();
  await page.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.solarEpoch === '2026-11-26T00:00:00.000Z');
  await ready(page, 'solar');

  const cameraBeforeEpoch = await page.evaluate(() => ({ ...window.__OTHER_WORLDS__.camera }));
  await page.getByRole('button', { name: 'Next day', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.solarEpoch === '2026-11-27T00:00:00.000Z');
  await ready(page, 'solar');
  check('next-day derivation updates the existing scene and shareable URL without moving the camera', page.url().includes('epoch=2026-11-27T00%3A00%3A00.000Z') && await page.evaluate((before) => {
    const current = window.__OTHER_WORLDS__;
    return window.__solarValidationCanvas === document.querySelector('.scene-canvas canvas') && Object.keys(before).every((key) => Math.abs(current.camera[key] - before[key]) < 0.000001);
  }, cameraBeforeEpoch));

  const playbackRates = [0.25, 1, 7, 30, 365];
  const playbackMeasurements = [];
  const historyBeforePlayback = await page.evaluate(() => window.__validationHistory.replace);
  await page.getByRole('button', { name: 'Play model time' }).click();
  await page.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.solarPlaying === 'true');
  for (const rate of playbackRates) {
    await page.getByLabel('Model time speed').selectOption(String(rate));
    await page.waitForFunction((expected) => {
      const data = document.querySelector('.scene-canvas')?.dataset;
      return data?.solarPlaying === 'true' && data.solarPlaybackRate === String(expected);
    }, rate);
    const sample = () => page.evaluate(() => ({
      now: performance.now(),
      epochMs: Date.parse(document.querySelector('.scene-canvas').dataset.solarEpoch),
      readoutMs: Date.parse(document.querySelector('.solar-time time').dateTime),
      replacements: window.__validationHistory.replace,
    }));
    const before = await sample();
    await page.waitForTimeout(1200);
    const after = await sample();
    const elapsedSeconds = (after.now - before.now) / 1000;
    const expectedDays = elapsedSeconds * rate;
    const actualDays = (after.epochMs - before.epochMs) / 86_400_000;
    const toleranceDays = Math.max(0.08, expectedDays * 0.12 + rate * 0.16);
    const status = `Playing at ${rate} ${rate === 1 ? 'day' : 'days'} / second · not a live clock.`;
    const measurement = { rate, elapsedSeconds, expectedDays, actualDays, toleranceDays, readoutLagMs: after.epochMs - after.readoutMs, replacements: after.replacements - historyBeforePlayback };
    playbackMeasurements.push(measurement);
    check(`elapsed-time Solar playback tracks ${rate} days/second without URL churn`, actualDays > 0 && Math.abs(actualDays - expectedDays) <= toleranceDays && after.replacements === historyBeforePlayback && await page.getByText(status, { exact: true }).isVisible() && await page.getByRole('button', { name: 'Pause model time' }).getAttribute('aria-pressed') === 'true', measurement);
  }
  await shot(page, 'desktop-solar-time');
  await page.getByRole('button', { name: 'Pause model time' }).click();
  await page.waitForFunction(() => {
    const epoch = document.querySelector('.solar-time time')?.dateTime;
    return document.querySelector('.scene-canvas')?.dataset.solarPlaying === 'false' && new URLSearchParams(location.search).get('epoch') === epoch;
  });
  const pausedEpoch = await page.locator('.solar-time time').getAttribute('datetime');
  const historyAfterPause = await page.evaluate(() => window.__validationHistory.replace);
  await page.waitForTimeout(650);
  check('pause commits exactly one stable precise epoch and matching exact link', historyAfterPause - historyBeforePlayback === 1 && new URL(page.url()).searchParams.get('epoch') === pausedEpoch && await page.locator('.solar-time time').getAttribute('datetime') === pausedEpoch && await page.locator('.scene-canvas').getAttribute('data-solar-epoch') === pausedEpoch && await page.getByText('Paused · date choices select 00:00 UTC.', { exact: true }).isVisible() && await page.evaluate(() => window.__solarValidationCanvas === document.querySelector('.scene-canvas canvas')), { pausedEpoch, historyBeforePlayback, historyAfterPause, playbackMeasurements });
  const pausedSolarUrl = page.url();
  await page.reload({ waitUntil: 'networkidle' });
  await ready(page, 'solar');
  check('paused playback exact link reload restores the precise epoch without autoplay', page.url() === pausedSolarUrl && await page.locator('.solar-time time').getAttribute('datetime') === pausedEpoch && await page.getByRole('button', { name: 'Play model time' }).getAttribute('aria-pressed') === 'false');

  await page.getByRole('button', { name: 'Play model time' }).click();
  await page.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.solarPlaying === 'true');
  await page.getByLabel('Choose UTC date').fill('2027-01-02');
  await page.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.solarEpoch === '2027-01-02T00:00:00.000Z' && document.querySelector('.scene-canvas')?.dataset.solarPlaying === 'false');
  check('manual date selection cancels playback without recommitting a stale render-clock instant', await page.locator('.solar-time time').getAttribute('datetime') === '2027-01-02T00:00:00.000Z' && new URL(page.url()).searchParams.get('epoch') === '2027-01-02T00:00:00.000Z' && await page.getByRole('button', { name: 'Play model time' }).isVisible());
  const selectedSolarUrl = page.url();
  await page.reload({ waitUntil: 'networkidle' });
  await ready(page, 'solar');
  check('selected Solar System epoch survives an exact-link reload at 00:00 UTC', page.url() === selectedSolarUrl && await page.locator('.solar-time time').getAttribute('datetime') === '2027-01-02T00:00:00.000Z' && await page.locator('.solar-time time').getByText('02 JAN 2027 · 00:00 UTC', { exact: true }).isVisible());
  check('cold Solar exact-link reload makes zero NASA catalogue requests', catalogueRequestTotal(mainCatalogueRequests()) === 0, mainCatalogueRequests());

  await page.mouse.move(1040, 420);
  await page.mouse.down();
  await page.mouse.move(1110, 455, { steps: 8 });
  await page.mouse.up();
  await page.evaluate(() => { window.__solarSettleReference = null; });
  await page.waitForFunction(() => {
    const current = window.__OTHER_WORLDS__?.camera;
    if (!current) return false;
    const previous = window.__solarSettleReference;
    window.__solarSettleReference = { ...current };
    return previous && Object.keys(previous).every((key) => Math.abs(current[key] - previous[key]) < 0.0001);
  }, null, { polling: 2100, timeout: 15000 });
  await ready(page, 'solar');
  const draggedSolarCamera = await page.evaluate(() => ({ ...window.__OTHER_WORLDS__.camera }));
  await page.getByRole('button', { name: 'Next day', exact: true }).click();
  await ready(page, 'solar');
  const cameraAfterEpoch = await page.evaluate(() => ({ ...window.__OTHER_WORLDS__.camera }));
  check('camera orbit remains coherent across later epoch changes', Object.keys(draggedSolarCamera).every((key) => Math.abs(cameraAfterEpoch[key] - draggedSolarCamera[key]) < 0.01), { before: draggedSolarCamera, after: cameraAfterEpoch });
  await shot(page, 'desktop-solar-selected');
  await page.getByRole('button', { name: 'Reset to reference epoch' }).click();
  await page.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.solarEpoch === '2026-11-26T00:00:00.000Z');
  check('reset restores the preserved epoch and removes redundant URL time state', !page.url().includes('epoch=') && await page.getByRole('button', { name: 'Reset to reference epoch' }).isDisabled());
  await page.getByLabel('Choose UTC date').fill('1999-12-31');
  check('out-of-window date input preserves the selected epoch and visible draft without a page error', await page.getByText('Use 2000-01-01 through 2100-01-01 UTC · epoch unchanged.', { exact: true }).isVisible() && await page.locator('.solar-time time').getAttribute('datetime') === '2026-11-26T00:00:00.000Z' && await page.getByLabel('Choose UTC date').getAttribute('aria-invalid') === 'true' && await page.getByLabel('Choose UTC date').inputValue() === '1999-12-31');
  await page.getByLabel('Choose UTC date').fill('2026-11-26');
  check('valid date recovery clears the input error even when the epoch was unchanged', await page.getByLabel('Choose UTC date').getAttribute('aria-invalid') === 'false' && await page.getByLabel('Choose UTC date').inputValue() === '2026-11-26' && await page.getByText('Paused · date choices select 00:00 UTC.', { exact: true }).isVisible());
  performance.solar = await page.evaluate(() => ({ ...window.__OTHER_WORLDS__ }));

  await page.evaluate(() => { window.__catalogueJourneyCanvas = document.querySelector('.scene-canvas canvas'); });
  await page.getByRole('button', { name: 'Travel to nearby suns' }).click();
  await ready(page, 'neighbourhood');
  const goldenPathCatalogueRequests = mainCatalogueRequests();
  check('Earth to Solar to neighbourhood deduplicates each NASA file to exactly one request', catalogueFiles.every((file) => goldenPathCatalogueRequests[file] === 1), goldenPathCatalogueRequests);
  check('catalogue arrival updates the retained Solar renderer without replacing its canvas', await page.evaluate(() => window.__catalogueJourneyCanvas === document.querySelector('.scene-canvas canvas')));
  check('Gaia neighbourhood discloses measured astrometry, derived time, fixed radius, incompleteness, and the unofficial thread', await page.getByText('Gaia DR3 measured J2016.0 astrometry · derived selected-time directions · fixed reference-distance display · illustrative six-star thread · not a complete census', { exact: true }).isVisible() && await page.getByText('Gaia DR3 neighbourhood / J2016.0', { exact: true }).isVisible() && await page.evaluate(() => document.querySelector('.scene-canvas')?.dataset.gaiaReferenceThreadSourceIds?.split(',').length === 6));
  check('Gaia selected time starts at J2016.0 with no playback or redundant URL state', await page.locator('.gaia-time output').textContent() === 'J2016.0 · reference epoch · TCB' && !page.url().includes('gaiaTime=') && await page.getByRole('button', { name: /Play/ }).count() === 0 && await page.getByRole('button', { name: 'Reset to Gaia J2016.0' }).isDisabled());
  await noOverflow(page, 'desktop Gaia neighbourhood');
  await shot(page, 'desktop-neighbourhood');
  await page.evaluate(() => { window.__gaiaValidationCanvas = document.querySelector('.scene-canvas canvas'); });
  const gaiaBefore = await page.evaluate(() => ({ camera: { ...window.__OTHER_WORLDS__.camera }, nasa: document.querySelector('.scene-canvas')?.dataset.nasaHostPositions }));
  await page.getByRole('button', { name: 'Next 1,000 years' }).click();
  await page.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.gaiaYearOffset === '1000');
  await ready(page, 'neighbourhood');
  check('Gaia thousand-year step updates the exact URL and readout', page.url().includes('view=neighbourhood&gaiaTime=1000') && await page.locator('.gaia-time output').textContent() === 'J2016.0 + 1,000 Julian years · TCB' && await page.evaluate(() => window.__OTHER_WORLDS__?.gaiaYearOffset === 1000));
  check('Gaia time preserves canvas, camera, controls, and the independent NASA host geometry', await page.evaluate((before) => {
    const camera = window.__OTHER_WORLDS__.camera;
    return window.__gaiaValidationCanvas === document.querySelector('.scene-canvas canvas') && Object.keys(before.camera).every((key) => Math.abs(camera[key] - before.camera[key]) < 0.000001) && document.querySelector('.scene-canvas')?.dataset.nasaHostPositions === before.nasa;
  }, gaiaBefore));
  check('WebGL Barnard probe matches independent selected-time RA/Dec and actual Float32 display coordinates', await page.evaluate((expected) => {
    const data = document.querySelector('.scene-canvas')?.dataset;
    const display = data?.gaiaBarnardDisplay?.split(',').map(Number) ?? [];
    return Math.abs(Number(data?.gaiaBarnardRaDeg) - expected.ra) < 1e-10 && Math.abs(Number(data?.gaiaBarnardDecDeg) - expected.dec) < 1e-10 && display.length === 3 && display.every((value, index) => Math.abs(value - expected.displayPosition[index]) < 0.000002) && Math.abs(Math.hypot(...display) - expected.displayRadius) < 0.000002;
  }, barnardAt1000), { expected: barnardAt1000 });
  await shot(page, 'desktop-gaia-selected-time');
  const selectedGaiaUrl = page.url();
  await page.reload({ waitUntil: 'networkidle' });
  await ready(page, 'neighbourhood');
  check('Gaia exact-link reload restores the selected integer offset and derived geometry', page.url() === selectedGaiaUrl && await page.locator('.gaia-time output').textContent() === 'J2016.0 + 1,000 Julian years · TCB' && await page.evaluate((expected) => window.__OTHER_WORLDS__?.gaiaYearOffset === 1000 && Math.abs(Number(document.querySelector('.scene-canvas')?.dataset.gaiaBarnardDecDeg) - expected.dec) < 1e-10, barnardAt1000));
  await page.evaluate(() => { window.__gaiaValidationCanvas = document.querySelector('.scene-canvas canvas'); });
  const gaiaAfterReload = await page.evaluate(() => ({ camera: { ...window.__OTHER_WORLDS__.camera }, nasa: document.querySelector('.scene-canvas')?.dataset.nasaHostPositions }));
  const gaiaSlider = page.getByRole('slider', { name: 'Years from Gaia J2016.0' });
  await gaiaSlider.focus();
  await gaiaSlider.press('End');
  await page.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.gaiaYearOffset === '10000');
  check('Gaia slider End reaches +10,000 and disables only the upper step', await gaiaSlider.inputValue() === '10000' && page.url().includes('gaiaTime=10000') && await page.getByRole('button', { name: 'Next 1,000 years' }).isDisabled() && await page.getByRole('button', { name: 'Previous 1,000 years' }).isEnabled());
  await gaiaSlider.press('Home');
  await page.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.gaiaYearOffset === '-10000');
  check('Gaia slider Home reaches −10,000 and disables only the lower step', await gaiaSlider.inputValue() === '-10000' && page.url().includes('gaiaTime=-10000') && await page.getByRole('button', { name: 'Previous 1,000 years' }).isDisabled() && await page.getByRole('button', { name: 'Next 1,000 years' }).isEnabled());
  await gaiaSlider.press('ArrowRight');
  await page.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.gaiaYearOffset === '-9999');
  check('Gaia slider supports exact integer years without recreating or moving the scene', page.url().includes('gaiaTime=-9999') && await page.evaluate((before) => {
    const camera = window.__OTHER_WORLDS__.camera;
    return window.__gaiaValidationCanvas === document.querySelector('.scene-canvas canvas') && Object.keys(before.camera).every((key) => Math.abs(camera[key] - before.camera[key]) < 0.000001) && document.querySelector('.scene-canvas')?.dataset.nasaHostPositions === before.nasa;
  }, gaiaAfterReload));
  await page.getByRole('button', { name: 'Reset to Gaia J2016.0' }).click();
  await page.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.gaiaYearOffset === '0');
  check('Gaia reset restores the reference epoch and removes URL time state', await page.getByRole('button', { name: 'Reset to Gaia J2016.0' }).isDisabled() && !page.url().includes('gaiaTime='));
  const spatialSnapshot = async () => page.evaluate(() => {
    const data = document.querySelector('.scene-canvas')?.dataset;
    const ids = data?.gaiaDrawnSourceIds?.split(',').filter(Boolean) ?? [];
    return {
      catalogue: Number(data?.gaiaCatalogueCount), drawn: Number(data?.gaiaVisibleCount), culled: Number(data?.gaiaCulledCount),
      full: Number(data?.gaiaFullDetailCount), reduced: Number(data?.gaiaReducedDetailCount), nodes: Number(data?.gaiaSpatialNodeCount),
      leaves: Number(data?.gaiaSpatialLeafCount), visited: Number(data?.gaiaSpatialVisitedNodes), updateMs: Number(data?.gaiaSpatialUpdateMs),
      idCount: ids.length, uniqueIds: new Set(ids).size, camera: { ...window.__OTHER_WORLDS__.camera },
    };
  });
  const spatialInitial = await spatialSnapshot();
  check('spatial Gaia LOD conserves 384 exact IDs with deterministic culling and two non-aggregate detail tiers', spatialInitial.catalogue === 384 && spatialInitial.drawn === 373 && spatialInitial.culled === 11 && spatialInitial.full === 213 && spatialInitial.reduced === 160 && spatialInitial.nodes === 224 && spatialInitial.leaves === 185 && spatialInitial.visited <= spatialInitial.nodes && spatialInitial.idCount === spatialInitial.drawn && spatialInitial.uniqueIds === spatialInitial.drawn && Number.isFinite(spatialInitial.updateMs) && spatialInitial.updateMs >= 0, spatialInitial);
  const fullGaiaHover = await hoverTarget(page, gaiaClickTarget, `gaia:${gaiaClickTarget.sourceId}`, 'Full-detail Gaia source');
  check('full-detail hover preserves the exact Gaia source ID, tier, and published J2016.0 distance', fullGaiaHover.data.hoverSourceId === gaiaClickTarget.sourceId && fullGaiaHover.data.hoverTier === 'full' && fullGaiaHover.tooltip.includes('Full-detail point · exact source') && fullGaiaHover.tooltip.includes('pc J2016.0 geometric median'), fullGaiaHover.tooltip);
  await shot(page, 'desktop-gaia-full-hover');
  await page.mouse.click(gaiaClickTarget.x, gaiaClickTarget.y);
  await page.waitForTimeout(200);
  check('WebGL picking opens the exact full-detail Gaia source inspector without treating the tap as a drag', await page.locator('.gaia-inspector').isVisible() && await page.locator('.gaia-inspector').getByText(`Gaia DR3 ${gaiaClickTarget.sourceId}`, { exact: true }).isVisible() && await page.locator('.scene-canvas').getAttribute('data-manipulation') === 'rest', gaiaClickTarget);
  if (await page.locator('.gaia-inspector').isVisible()) await page.getByRole('button', { name: 'Close Gaia source inspector' }).click();
  const reducedClickTarget = { sourceId: '2395413147718069504', x: 1176.5588289185025, y: 605.0412271465138 };
  const reducedGaiaHover = await hoverTarget(page, reducedClickTarget, `gaia:${reducedClickTarget.sourceId}`, 'Reduced-detail Gaia source');
  check('reduced-detail hover preserves the same exact identity and measurement provenance without aggregation', reducedGaiaHover.data.hoverSourceId === reducedClickTarget.sourceId && reducedGaiaHover.data.hoverTier === 'reduced' && reducedGaiaHover.tooltip.includes('Reduced-detail point · exact source') && reducedGaiaHover.tooltip.includes('pc J2016.0 geometric median'), reducedGaiaHover.tooltip);
  await shot(page, 'desktop-gaia-reduced-hover');
  const nasaSnapshot = await framingSnapshot(page);
  const nasaTargets = await page.locator('.scene-canvas').evaluate((element) => {
    const names = JSON.parse(element.dataset.nasaHostNames ?? '[]');
    const positions = element.dataset.nasaHostPositions?.split(',').map(Number) ?? [];
    return names.map((hostname, index) => ({ hostname, point: positions.slice(index * 3, index * 3 + 3) }));
  });
  const projectedNasaTargets = nasaTargets.map(({ hostname, point }) => ({ hostname, ...projectedWorldPoint(nasaSnapshot, point) })).filter((point) => point.x >= 0 && point.x < nasaSnapshot.width && point.y >= 0 && point.y < nasaSnapshot.height && point.z > -1 && point.z < 1);
  const visibleNasaTargets = await page.evaluate((candidates) => candidates.filter((point) => document.elementFromPoint(point.x, point.y)?.tagName === 'CANVAS'), projectedNasaTargets);
  const nasaTarget = visibleNasaTargets.find((point) => point.hostname === 'TRAPPIST-1');
  if (!nasaTarget) throw new Error('TRAPPIST-1 is not unobscured for NASA host validation.');
  const nasaHover = await hoverTarget(page, nasaTarget, 'host:TRAPPIST-1', 'NASA exoplanet host');
  check('NASA host hover is distinguishable from Gaia and retains archive distance and system multiplicity', nasaHover.data.hoverKind === 'host' && nasaHover.data.hoverActionable === 'true' && nasaHover.tooltip.includes('NASA host') && nasaHover.tooltip.includes('pc from Earth') && nasaHover.tooltip.includes('catalogued'), nasaHover.tooltip);
  await shot(page, 'desktop-nasa-host-hover');
  await page.mouse.click(nasaTarget.x, nasaTarget.y);
  await ready(page, 'system');
  check('activating a hovered NASA host clears transient inspection on the actual destination view', await page.evaluate(() => window.__OTHER_WORLDS__?.planet === 'TRAPPIST-1 b') && page.url().includes('planet=TRAPPIST-1+b') && await page.locator('.scene-object-tooltip').evaluate((element) => element.hidden) && await page.locator('.scene-canvas').evaluate((element) => !element.dataset.hoverKey && !element.dataset.hoverSourceId && element.dataset.hoverSuppressed === 'true'));
  await page.goBack({ waitUntil: 'networkidle' });
  await ready(page, 'neighbourhood');
  await page.mouse.move(0, 0);
  await page.waitForFunction(() => document.querySelector('.scene-object-tooltip')?.hidden);
  let reducedPicked = false;
  if (await page.evaluate((sourceId) => document.querySelector('.scene-canvas')?.dataset.gaiaReducedSourceIds?.split(',').includes(sourceId), reducedClickTarget.sourceId)) {
    await page.mouse.click(reducedClickTarget.x, reducedClickTarget.y);
    await page.waitForTimeout(200);
    reducedPicked = await page.locator('.gaia-inspector').isVisible() && await page.locator('.gaia-inspector').getByText(`Gaia DR3 ${reducedClickTarget.sourceId}`, { exact: true }).isVisible();
  }
  check('WebGL picking preserves the exact source ID in the reduced-detail buffer', reducedPicked, reducedClickTarget);
  if (await page.locator('.gaia-inspector').isVisible()) await page.getByRole('button', { name: 'Close Gaia source inspector' }).click();
  await page.mouse.move(1030, 420);
  await page.mouse.wheel(0, 520);
  await page.waitForFunction(() => window.__OTHER_WORLDS__.camera.z > 50);
  await ready(page, 'neighbourhood');
  const spatialWide = await spatialSnapshot();
  check('wheel input immediately re-evaluates the spatial view and shifts distant nodes to reduced sprites', spatialWide.catalogue === 384 && spatialWide.drawn === 384 && spatialWide.culled === 0 && spatialWide.full === 192 && spatialWide.reduced === 192 && spatialWide.full < spatialInitial.full && spatialWide.reduced > spatialInitial.reduced && spatialWide.idCount === spatialWide.uniqueIds, spatialWide);
  await shot(page, 'desktop-gaia-spatial-wide');
  await page.mouse.wheel(0, -520);
  await page.waitForFunction(() => Math.abs(window.__OTHER_WORLDS__.camera.z - 44) < 0.000001);
  await ready(page, 'neighbourhood');
  const spatialRestored = await spatialSnapshot();
  check('reverse wheel travel restores the original camera, exact source set, and full/reduced counts on the same canvas', spatialRestored.drawn === spatialInitial.drawn && spatialRestored.culled === spatialInitial.culled && spatialRestored.full === spatialInitial.full && spatialRestored.reduced === spatialInitial.reduced && Object.keys(spatialInitial.camera).every((key) => Math.abs(spatialRestored.camera[key] - spatialInitial.camera[key]) < 0.000001) && await page.evaluate(() => window.__gaiaValidationCanvas === document.querySelector('.scene-canvas canvas')), spatialRestored);
  await page.getByRole('button', { name: 'Next 1,000 years' }).click();
  await page.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.gaiaYearOffset === '1000');
  check('Gaia survey and Milky Way figures plus their local images stay out of the cold scene until the method is requested', await page.locator('.gaia-survey-context, .milky-way-context').count() === 0 && await page.evaluate(() => ['/images/gaia-edr3-source-density.jpg', '/images/milky-way-gaia-2025-labelled.jpg'].every((src) => performance.getEntriesByName(new URL(src, location.href).href).length === 0)));
  const milkyWayJourneyBefore = await page.evaluate(() => {
    window.__milkyWayCanvas = document.querySelector('.scene-canvas canvas');
    return { url: location.href, cameraPose: document.querySelector('.scene-canvas')?.dataset.cameraPose };
  });
  const milkyWayMethodStarted = Date.now();
  await page.getByText('Catalogue & distance method', { exact: true }).click();
  await page.waitForFunction(() => {
    const survey = document.querySelector('.gaia-survey-map img');
    const galaxy = document.querySelector('.milky-way-artwork img');
    return survey?.complete && survey.naturalWidth === 1500 && survey.naturalHeight === 750 && galaxy?.complete && galaxy.naturalWidth === 1000 && galaxy.naturalHeight === 1000;
  });
  performance.milkyWayMethodOpenMs = Date.now() - milkyWayMethodStarted;
  check('Gaia survey method loads the exact local ESA image with source and license links', await page.locator('.gaia-survey-map img').getAttribute('src') === '/images/gaia-edr3-source-density.jpg' && await page.getByRole('link', { name: 'ESA/Gaia/DPAC source' }).getAttribute('href') === 'https://www.cosmos.esa.int/web/gaia/dr3-where-are-the-stars' && await page.locator('.gaia-survey-context').getByRole('link', { name: 'CC BY-SA 3.0 IGO' }).getAttribute('href') === 'https://creativecommons.org/licenses/by-sa/3.0/igo/');
  const surveyPoints = await page.locator('.gaia-survey-selection-point').evaluateAll((elements) => elements.map((element) => ({ sourceId: element.getAttribute('data-source-id'), x: Number(element.getAttribute('cx')), y: Number(element.getAttribute('cy')) })));
  check('Gaia survey overlay contains every one of the 384 exact reference source IDs without aggregation', surveyPoints.length === surveyReference.length && new Set(surveyPoints.map((point) => point.sourceId)).size === 384 && surveyReference.every((point, index) => surveyPoints[index]?.sourceId === point.sourceId));
  check('Gaia survey overlay matches independent J2016.0 Galactic Hammer coordinates for all 384 sources', surveyReference.every((point, index) => Math.abs(surveyPoints[index]?.x - point.x) < 0.001 && Math.abs(surveyPoints[index]?.y - point.y) < 0.001));
  const surveyReferenceFingerprint = JSON.stringify(surveyPoints);
  check('Gaia survey caption fixes the reference epoch and rejects current-view, completeness, and brightness misreadings', await page.locator('.gaia-survey-context figcaption').evaluate((element) => /fixed J2016\.0 reference selection/.test(element.textContent) && /non-uniform and incomplete/.test(element.textContent) && /not stellar brightness or your current view/.test(element.textContent) && /Time and observer controls do not redraw it/.test(element.textContent)));
  check('Milky Way method loads the exact local Gaia artwork with retained source annotation, credit, and license', await page.locator('.milky-way-context').evaluate((figure) => {
    const image = figure.querySelector('.milky-way-artwork img');
    const links = [...figure.querySelectorAll('a')];
    return figure.dataset.status === 'IMAGINED' && figure.dataset.artworkDate === '2025-01' && figure.dataset.solarSystemLocation === 'SOURCE_ANNOTATED' && image?.getAttribute('src') === '/images/milky-way-gaia-2025-labelled.jpg' && image?.naturalWidth === 1000 && image?.naturalHeight === 1000 && links.some((link) => link.getAttribute('href') === 'https://www.cosmos.esa.int/web/gaia/milky-way') && links.some((link) => link.getAttribute('href') === 'https://creativecommons.org/licenses/by-sa/3.0/igo/') && links.some((link) => link.getAttribute('href') === '/images/milky-way-gaia-2025-labelled.jpg' && link.getAttribute('target') === '_blank');
  }));
  check('Milky Way caption and alternative text distinguish imagined artwork from an observed or complete galaxy', await page.locator('.milky-way-context').evaluate((figure) => {
    const caption = figure.querySelector('figcaption')?.textContent ?? '';
    const alt = figure.querySelector('img')?.getAttribute('alt') ?? '';
    return /nobody has photographed the Milky Way from outside/.test(caption) && /educated guesses from incomplete data/.test(caption) && /not a solved structure or an observed surface/.test(caption) && /Time, observer, and camera controls do not redraw it/.test(caption) && /Sun marked below the Galactic centre/.test(alt) && /not an exterior photograph/.test(alt);
  }));
  check('Milky Way artwork remains bounded, local, and inside the unchanged neighbourhood journey and canvas', await page.evaluate((before) => {
    const figure = document.querySelector('.milky-way-context').getBoundingClientRect();
    const panel = document.querySelector('.gaia-method > div').getBoundingClientRect();
    const resources = performance.getEntriesByType('resource').filter((entry) => entry.name.includes('/images/milky-way-gaia-2025-labelled.jpg'));
    return figure.left >= panel.left && figure.right <= panel.right && resources.length === 1 && new URL(resources[0].name).origin === location.origin && location.href === before.url && document.querySelector('.scene-canvas')?.dataset.cameraPose === before.cameraPose && window.__milkyWayCanvas === document.querySelector('.scene-canvas canvas') && document.querySelector('.app')?.dataset.view === 'neighbourhood';
  }, milkyWayJourneyBefore));
  const fullSizeArtworkLink = page.getByRole('link', { name: 'Open the full-size Milky Way artwork' });
  await fullSizeArtworkLink.focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  const artworkFocusVisible = await fullSizeArtworkLink.evaluate((link) => document.activeElement === link && link.matches(':focus-visible') && getComputedStyle(link).outlineStyle !== 'none' && Number.parseFloat(getComputedStyle(link).outlineWidth) >= 2);
  const [artworkTab] = await Promise.all([page.waitForEvent('popup'), page.keyboard.press('Enter')]);
  await artworkTab.waitForLoadState('load');
  check('full-size Milky Way artwork has visible keyboard focus and opens the exact local 1000px image', artworkFocusVisible && artworkTab.url() === new URL('/images/milky-way-gaia-2025-labelled.jpg', base).href && await artworkTab.locator('img').evaluate((image) => image.complete && image.naturalWidth === 1000 && image.naturalHeight === 1000));
  await artworkTab.close();
  const gaiaSelector = page.getByLabel('Inspect by Gaia source ID');
  check('Gaia audit exposes all 384 exact string source IDs plus an empty choice', await gaiaSelector.locator('option').count() === 385);
  check('Gaia method links scientific sources and discloses motion, spatial LOD, and unofficial-thread limits', await page.getByRole('link', { name: 'Astrometry field definitions' }).getAttribute('href') === gaia.source.astrometryDocumentation && await page.getByRole('link', { name: 'IAU constellation perspective' }).getAttribute('href') === 'https://www.iau.org/IAU/IAU/Astronomy-FAQs/Constellations.aspx' && await page.getByText(/Radial velocity is zero only as an explicit model assumption/).isVisible() && await page.getByText(/display-space octree/).isVisible() && await page.getByText(/no synthetic aggregate stars or binary pages/i).isVisible() && await page.getByText(/not a Gaia crossmatch/).isVisible() && await page.getByText(/The faint six-source thread is an application-only visual guide, not an IAU constellation or physical association/).isVisible());
  const desktopGaiaMethodGeometry = await page.evaluate(() => {
    const panel = document.querySelector('.gaia-method > div').getBoundingClientRect();
    const course = document.querySelector('.neighbourhood-copy .primary-button').getBoundingClientRect();
    const time = document.querySelector('.gaia-time').getBoundingClientRect();
    return { panelTop: panel.top, panelBottom: panel.bottom, panelLeft: panel.left, panelRight: panel.right, courseRight: course.right, timeTop: time.top, viewportWidth: innerWidth, viewportHeight: innerHeight };
  });
  check('desktop Gaia method stays bounded and clears the course action and time instrument', desktopGaiaMethodGeometry.panelTop >= 0 && desktopGaiaMethodGeometry.panelBottom <= desktopGaiaMethodGeometry.viewportHeight && desktopGaiaMethodGeometry.panelBottom <= desktopGaiaMethodGeometry.timeTop && desktopGaiaMethodGeometry.panelRight <= desktopGaiaMethodGeometry.viewportWidth && desktopGaiaMethodGeometry.panelLeft >= desktopGaiaMethodGeometry.courseRight, desktopGaiaMethodGeometry);
  await page.locator('.milky-way-context').scrollIntoViewIfNeeded();
  await shot(page, 'desktop-milky-way-context');
  await page.locator('.gaia-survey-context').scrollIntoViewIfNeeded();
  await shot(page, 'desktop-gaia-method');
  await gaiaSelector.selectOption(BARNARD_SOURCE_ID);
  const barnardInspectorText = await page.locator('.gaia-inspector').textContent();
  check('selected-time source inspection retains published distance and measurement uncertainties', await page.locator('.gaia-inspector').isVisible() && barnardInspectorText?.includes(`Gaia DR3 ${BARNARD_SOURCE_ID}`) && barnardInspectorText.includes('546.976 ± 0.040 mas') && barnardInspectorText.includes('1.8280–1.8282') && barnardInspectorText.includes('-801.551 ± 0.032') && barnardInspectorText.includes('10362.394 ± 0.036'));
  check('selected-time inspector distinguishes derived RA/Dec from J2016.0 distance and discloses model limits', barnardInspectorText?.includes(`${barnardAt1000.ra.toFixed(6)}° / ${barnardAt1000.dec.toFixed(6)}°`) && barnardInspectorText.includes('J2016.0 distance') && barnardInspectorText.includes('zero by assumption') && barnardInspectorText.includes('no full-covariance propagation') && barnardInspectorText.includes('Display radius remains fixed'));
  check('source selection closes the method panel without losing the inspector', !await page.locator('.gaia-method').evaluate((element) => element.open) && await page.locator('.gaia-inspector').isVisible());
  const desktopGaiaInspectorGeometry = await page.evaluate(() => {
    const inspector = document.querySelector('.gaia-inspector').getBoundingClientRect();
    const time = document.querySelector('.gaia-time').getBoundingClientRect();
    return { inspectorBottom: inspector.bottom, timeTop: time.top, timeVisible: getComputedStyle(document.querySelector('.gaia-time')).display !== 'none' };
  });
  check('desktop selected-time inspector and time instrument remain visible without overlap', desktopGaiaInspectorGeometry.timeVisible && desktopGaiaInspectorGeometry.inspectorBottom <= desktopGaiaInspectorGeometry.timeTop, desktopGaiaInspectorGeometry);
  await shot(page, 'desktop-gaia-source');
  await page.getByRole('button', { name: 'Close Gaia source inspector' }).click();
  await page.getByRole('button', { name: 'Reset to Gaia J2016.0' }).click();
  performance.neighbourhood = await page.evaluate(() => {
    const data = document.querySelector('.scene-canvas')?.dataset;
    return { ...window.__OTHER_WORLDS__, gaiaSpatial: { catalogue: Number(data?.gaiaCatalogueCount), drawn: Number(data?.gaiaVisibleCount), culled: Number(data?.gaiaCulledCount), full: Number(data?.gaiaFullDetailCount), reduced: Number(data?.gaiaReducedDetailCount), nodes: Number(data?.gaiaSpatialNodeCount), updateMs: Number(data?.gaiaSpatialUpdateMs) } };
  });

  await page.getByRole('button', { name: 'Next 1,000 years' }).click();
  await page.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.gaiaYearOffset === '1000');
  await ready(page, 'neighbourhood');
  await page.evaluate(() => { window.__gaiaValidationCanvas = document.querySelector('.scene-canvas canvas'); });
  const observerBefore = await page.evaluate(() => ({
    camera: { ...window.__OTHER_WORLDS__.camera },
    nasa: document.querySelector('.scene-canvas')?.dataset.nasaHostPositions,
    thread: document.querySelector('.scene-canvas')?.dataset.gaiaReferenceThread,
  }));
  await page.getByRole('button', { name: 'Observe from Barnard’s Star' }).click();
  await page.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.gaiaObserver === 'barnard');
  await ready(page, 'neighbourhood');
  check('observer shift preserves exact selected time, canvas, camera, and controls while creating a shareable URL', page.url().includes('view=neighbourhood&gaiaTime=1000&gaiaObserver=barnard') && await page.locator('.gaia-time output').textContent() === 'J2016.0 + 1,000 Julian years · TCB' && await page.evaluate((before) => {
    const data = document.querySelector('.scene-canvas')?.dataset;
    const camera = window.__OTHER_WORLDS__.camera;
    return window.__gaiaValidationCanvas === document.querySelector('.scene-canvas canvas') && Object.keys(before.camera).every((key) => Math.abs(camera[key] - before.camera[key]) < 0.000001) && window.__OTHER_WORLDS__.gaiaYearOffset === 1000 && window.__OTHER_WORLDS__.gaiaObserver === 'barnard' && data?.gaiaObserverSourceId === '4472832130942575872' && data?.gaiaObserverDisplay === '0,0,0';
  }, observerBefore));
  check('Barnard observer retains 383 eligible sources, excludes its self-direction, and hides the independent NASA overlay', await page.evaluate(() => {
    const data = document.querySelector('.scene-canvas')?.dataset;
    return data?.gaiaCatalogueCount === '383' && data?.nasaHostPositions === undefined && data?.gaiaBarnardRaDeg === undefined && data?.gaiaBarnardDecDeg === undefined && data?.gaiaBarnardDisplay === undefined;
  }) && await page.locator('.neighbourhood-copy > p', { hasText: /NASA hosts are hidden/ }).isVisible());
  check('WebGL observer-relative source probe matches independent subtraction, RA/Dec, model distance, and Float32 display coordinates', await page.evaluate((expected) => {
    const data = document.querySelector('.scene-canvas')?.dataset;
    const relative = data?.gaiaPatternPositionPc?.split(',').map(Number) ?? [];
    const display = data?.gaiaPatternDisplay?.split(',').map(Number) ?? [];
    return data?.gaiaPatternSourceId === expected.sourceId && Math.abs(Number(data?.gaiaPatternRaDeg) - expected.ra) < 1e-10 && Math.abs(Number(data?.gaiaPatternDecDeg) - expected.dec) < 1e-10 && relative.every((value, index) => Math.abs(value - expected.relativePositionPc[index]) < 1e-12) && Math.abs(Number(data?.gaiaPatternObserverDistancePc) - expected.observerDistancePc) < 1e-12 && display.length === 3 && display.every((value, index) => Math.abs(value - expected.displayPosition[index]) < 0.000002) && Math.abs(Math.hypot(...display) - expected.displayRadius) < 0.000002;
  }, patternBarnardAt1000[0]), { expected: patternBarnardAt1000[0] });
  check('six real sources redraw the actual thread and home is the exact negative observer vector', await page.evaluate(({ expected, home, beforeThread, ids }) => {
    const data = document.querySelector('.scene-canvas')?.dataset;
    const thread = data?.gaiaReferenceThread?.split('|').map((point) => point.split(',').map(Number)) ?? [];
    const homeDisplay = data?.gaiaHomeDisplay?.split(',').map(Number) ?? [];
    const homeRelative = data?.gaiaHomePositionPc?.split(',').map(Number) ?? [];
    return data?.gaiaReferenceThreadSourceIds === ids.join(',') && data?.gaiaReferenceThread !== beforeThread && thread.length === 6 && thread.every((point, index) => point.every((value, axis) => Math.abs(value - expected[index].displayPosition[axis]) < 0.000002)) && homeDisplay.every((value, index) => Math.abs(value - home.displayPosition[index]) < 1e-10) && homeRelative.every((value, index) => Math.abs(value - home.relativePositionPc[index]) < 1e-12) && Math.abs(Number(data?.gaiaHomeDistancePc) - home.observerDistancePc) < 1e-12;
  }, { expected: patternBarnardAt1000, home: homeBarnardAt1000, beforeThread: observerBefore.thread, ids: patternIds }));
  await shot(page, 'desktop-gaia-barnard');
  const shiftedGaiaUrl = page.url();
  await page.reload({ waitUntil: 'networkidle' });
  await ready(page, 'neighbourhood');
  check('observer exact-link reload restores Barnard, selected time, 383 sources, and independent shifted geometry', page.url() === shiftedGaiaUrl && await page.evaluate((expected) => {
    const data = document.querySelector('.scene-canvas')?.dataset;
    return window.__OTHER_WORLDS__?.gaiaObserver === 'barnard' && window.__OTHER_WORLDS__?.gaiaYearOffset === 1000 && data?.gaiaCatalogueCount === '383' && Math.abs(Number(data?.gaiaPatternRaDeg) - expected.ra) < 1e-10 && Math.abs(Number(data?.gaiaPatternDecDeg) - expected.dec) < 1e-10;
  }, patternBarnardAt1000[0]));
  await page.evaluate(() => { window.__gaiaValidationCanvas = document.querySelector('.scene-canvas canvas'); });
  const shiftedReloadBefore = await page.evaluate(() => ({ camera: { ...window.__OTHER_WORLDS__.camera } }));
  await page.getByRole('button', { name: 'Next 1,000 years' }).click();
  await page.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.gaiaYearOffset === '2000');
  await ready(page, 'neighbourhood');
  check('shifted selected-time stepping updates the observer-relative buffer without recreating or moving the scene', page.url().includes('gaiaTime=2000&gaiaObserver=barnard') && await page.evaluate(({ expected, before }) => {
    const data = document.querySelector('.scene-canvas')?.dataset;
    const camera = window.__OTHER_WORLDS__.camera;
    return window.__gaiaValidationCanvas === document.querySelector('.scene-canvas canvas') && Object.keys(before.camera).every((key) => Math.abs(camera[key] - before.camera[key]) < 0.000001) && Math.abs(Number(data?.gaiaPatternRaDeg) - expected.ra) < 1e-10 && Math.abs(Number(data?.gaiaPatternDecDeg) - expected.dec) < 1e-10 && Math.abs(Number(data?.gaiaPatternObserverDistancePc) - expected.observerDistancePc) < 1e-12;
  }, { expected: patternBarnardAt2000[0], before: shiftedReloadBefore }));
  await shot(page, 'desktop-gaia-barnard-selected-time');
  performance.neighbourhoodBarnard = await page.evaluate(() => {
    const data = document.querySelector('.scene-canvas')?.dataset;
    return { ...window.__OTHER_WORLDS__, gaiaSpatial: { catalogue: Number(data?.gaiaCatalogueCount), drawn: Number(data?.gaiaVisibleCount), culled: Number(data?.gaiaCulledCount), full: Number(data?.gaiaFullDetailCount), reduced: Number(data?.gaiaReducedDetailCount), nodes: Number(data?.gaiaSpatialNodeCount), updateMs: Number(data?.gaiaSpatialUpdateMs) } };
  });
  await page.getByText('Catalogue & distance method', { exact: true }).click();
  const shiftedGaiaSelector = page.getByLabel('Inspect by Gaia source ID');
  check('shifted source audit exposes 383 selectable sources and omits only the observer', await shiftedGaiaSelector.locator('option').count() === 384 && await shiftedGaiaSelector.locator(`option[value="${BARNARD_SOURCE_ID}"]`).count() === 0);
  await shiftedGaiaSelector.selectOption(patternIds[0]);
  const shiftedInspectorText = await page.locator('.gaia-inspector').textContent();
  check('shifted inspector separates heliocentric published distance from observer-relative derived values and corrections', shiftedInspectorText?.includes('Barnard-centred RA / Dec') && shiftedInspectorText.includes('Model-relative distance') && shiftedInspectorText.includes('J2016.0 distance') && shiftedInspectorText.includes('heliocentric') && shiftedInspectorText.includes('no observer-relative interval') && shiftedInspectorText.includes('light-time') && shiftedInspectorText.includes('aberration'));
  await shot(page, 'desktop-gaia-barnard-source');
  await page.getByRole('button', { name: 'Close Gaia source inspector' }).click();
  await page.getByRole('button', { name: 'Return to the Sun observer' }).click();
  await page.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.gaiaObserver === 'sun');
  await ready(page, 'neighbourhood');
  check('return to Sun restores all 384 sources, Barnard diagnostics, the original NASA geometry, and the same camera and canvas', !page.url().includes('gaiaObserver=') && page.url().includes('gaiaTime=2000') && await page.evaluate(({ before, original, expected }) => {
    const data = document.querySelector('.scene-canvas')?.dataset;
    const camera = window.__OTHER_WORLDS__.camera;
    const thread = data?.gaiaReferenceThread?.split('|').map((point) => point.split(',').map(Number)) ?? [];
    return window.__gaiaValidationCanvas === document.querySelector('.scene-canvas canvas') && Object.keys(before.camera).every((key) => Math.abs(camera[key] - before.camera[key]) < 0.000001) && data?.gaiaCatalogueCount === '384' && data?.nasaHostPositions === original && data?.gaiaBarnardRaDeg !== undefined && data?.gaiaObserverSourceId === undefined && thread.length === 6 && thread.every((point, index) => point.every((value, axis) => Math.abs(value - expected[index].displayPosition[axis]) < 0.000002));
  }, { before: shiftedReloadBefore, original: observerBefore.nasa, expected: patternSunAt2000 }));
  await shot(page, 'desktop-gaia-sun-restored');
  await page.getByRole('button', { name: 'Reset to Gaia J2016.0' }).click();
  await page.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.gaiaYearOffset === '0');
  // Gate D: the inward gesture returns from the neighbourhood to the Solar System, and the outward gesture crosses back.
  await page.evaluate(() => { window.__boundaryGaiaCanvas = document.querySelector('.scene-canvas canvas'); });
  const gaiaReturn = await wheelTowardBoundary(page, -240, {
    untilView: 'solar',
    onGathering: async () => { await shot(page, 'desktop-neighbourhood-return-cue'); },
  });
  check('deliberate inward scroll from the neighbourhood gathers the home cue and returns to the Solar System on the same canvas', gaiaReturn.sawGathering && gaiaReturn.arrived && await page.evaluate(() => window.__boundaryGaiaCanvas === document.querySelector('.scene-canvas canvas')), gaiaReturn);
  await ready(page, 'solar');
  const solarOutward = await wheelTowardBoundary(page, 240, {
    untilView: 'neighbourhood',
    onGathering: async () => { await shot(page, 'desktop-solar-boundary-cue'); },
  });
  check('deliberate outward scroll from the Solar System gathers the cue and reaches the Gaia neighbourhood on the same canvas', solarOutward.sawGathering && solarOutward.arrived && await page.evaluate(() => window.__boundaryGaiaCanvas === document.querySelector('.scene-canvas canvas')), solarOutward);
  await ready(page, 'neighbourhood');
  check('the boundary detour preserves the exact Gaia observer and selected time', await page.locator('.scene-canvas').evaluate((element) => element.dataset.gaiaObserver === 'sun' && element.dataset.gaiaYearOffset === '0'));

  // Gate: derived Galactic frame orientation guides in the neighbourhood (D037 contract).
  check('Galactic frame starts hidden with no URL state and an explicit off toggle', await page.evaluate(() => document.querySelector('.scene-canvas')?.dataset.galacticFrame === undefined) && !page.url().includes('galacticFrame') && await page.getByRole('button', { name: 'Show the Galactic frame guides' }).getAttribute('aria-pressed') === 'false');
  const galacticCameraBefore = await page.evaluate(() => {
    window.__galacticFrameCanvas = document.querySelector('.scene-canvas canvas');
    return { ...window.__OTHER_WORLDS__.camera };
  });
  await page.getByRole('button', { name: 'Show the Galactic frame guides' }).click();
  await page.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.galacticFrame === 'on');
  await ready(page, 'neighbourhood');
  check('Galactic frame toggle creates an exact shareable link and publishes the reference-matched centre direction on the same canvas', page.url().includes('view=neighbourhood&galacticFrame=1') && await page.evaluate(({ centre, radius, toleranceDeg, tolerancePos, before }) => {
    const data = document.querySelector('.scene-canvas')?.dataset;
    const display = data?.galacticCentreDisplay?.split(',').map(Number) ?? [];
    const camera = window.__OTHER_WORLDS__.camera;
    return window.__galacticFrameCanvas === document.querySelector('.scene-canvas canvas') && Object.keys(before).every((key) => Math.abs(camera[key] - before[key]) < 0.000001) && Math.abs(Number(data?.galacticCentreRaDeg) - centre.ra) < toleranceDeg && Math.abs(Number(data?.galacticCentreDecDeg) - centre.dec) < toleranceDeg && data?.galacticCentreRendered === 'visible' && Number(data?.galacticPlaneRadius) === radius && data?.galacticPlaneSegments === '128' && display.length === 3 && display.every((value, index) => Math.abs(value - centre.display[index]) < tolerancePos);
  }, { centre: galacticCentreReference, radius: galacticGuideRadius, toleranceDeg: GALACTIC_TOLERANCE_DEG, tolerancePos: GALACTIC_TOLERANCE_POS, before: galacticCameraBefore }), galacticCentreReference);
  check('the rendered Galactic plane guide is the actual b = 0 direction circle at the enclosing display radius', await page.evaluate(({ expected, tolerancePos }) => {
    const circle = document.querySelector('.scene-canvas')?.dataset.galacticPlaneCircle?.split('|').map((point) => point.split(',').map(Number)) ?? [];
    return circle.length === expected.length && circle.every((point, index) => point.every((value, axis) => Math.abs(value - expected[index][axis]) < tolerancePos));
  }, { expected: galacticPlaneReference, tolerancePos: GALACTIC_TOLERANCE_POS }));
  check('Galactic frame disclosure and context frame keep the overlay definitional', await page.locator('.expedition-disclosure', { hasText: /derived Galactic frame guides/ }).isVisible() && await page.locator('.scene-context', { hasText: /derived Galactic frame guides/ }).isVisible());
  await shot(page, 'desktop-neighbourhood-galactic');
  const galacticFrameUrl = page.url();
  await page.reload({ waitUntil: 'networkidle' });
  await ready(page, 'neighbourhood');
  check('Galactic frame exact-link reload restores the overlay, toggle state, and derived geometry', page.url() === galacticFrameUrl && await page.getByRole('button', { name: 'Hide the Galactic frame guides' }).getAttribute('aria-pressed') === 'true' && await page.evaluate((centre) => {
    const data = document.querySelector('.scene-canvas')?.dataset;
    return data?.galacticFrame === 'on' && Math.abs(Number(data?.galacticCentreRaDeg) - centre.ra) < 0.000005 && data?.galacticPlaneCircle?.split('|').length === 128;
  }, galacticCentreReference));
  await page.evaluate(() => { window.__galacticFrameCanvas = document.querySelector('.scene-canvas canvas'); });
  await page.getByText('Catalogue & distance method', { exact: true }).click();
  check('Galactic method paragraph discloses the definitional overlay and the GRAVITY distance context', await page.getByText(/definitional geometry, not observed structures/).isVisible() && await page.getByText(/8,178 ± 13 \(stat\) ± 22 \(sys\) pc/).isVisible() && await page.getByRole('link', { name: 'IAU SOFA frame documentation' }).isVisible() && await page.getByRole('link', { name: 'GRAVITY 2019 distance' }).isVisible());
  await page.getByLabel('Inspect by Gaia source ID').selectOption(patternIds[0]);
  const galacticInspectorText = await page.locator('.gaia-inspector').textContent();
  const galacticInspectorMatch = galacticInspectorText?.match(/Galactic l \/ b([\d.]+)° \/ (-?[\d.]+)°/);
  check('inspector derives Galactic l/b from the displayed direction within the measured convention delta', Boolean(galacticInspectorMatch) && Math.abs(Number(galacticInspectorMatch[1]) - galacticProbeReference.l) < GALACTIC_TOLERANCE_DEG && Math.abs(Number(galacticInspectorMatch[2]) - galacticProbeReference.b) < GALACTIC_TOLERANCE_DEG && galacticInspectorText?.includes('definitional, not observed'), { printed: galacticInspectorMatch?.slice(1), expected: galacticProbeReference });
  await page.getByRole('button', { name: 'Close Gaia source inspector' }).click();
  const galacticCameraPose = await page.evaluate(() => document.querySelector('.scene-canvas')?.dataset.cameraPose?.split(',').map(Number));
  const liveCamera = new THREE.PerspectiveCamera(46, 1440 / 960, 0.1, 500);
  liveCamera.position.set(galacticCameraPose[0], galacticCameraPose[1], galacticCameraPose[2]);
  liveCamera.lookAt(galacticCameraPose[3], galacticCameraPose[4], galacticCameraPose[5]);
  liveCamera.updateMatrixWorld();
  const projectGuide = (point) => {
    const projected = new THREE.Vector3(...point).project(liveCamera);
    return { x: (projected.x + 1) * 720, y: (1 - projected.y) * 480, z: projected.z };
  };
  const galacticOccupiedPixels = gaia.stars.map((star) => {
    const radius = 5 + Math.log10(star.r_med_geo + 1) * 13;
    const ra = star.ra * Math.PI / 180;
    const dec = star.dec * Math.PI / 180;
    return projectGuide([radius * Math.cos(dec) * Math.cos(ra), radius * Math.sin(dec), radius * Math.cos(dec) * Math.sin(ra)]);
  });
  const hostValues = (await page.evaluate(() => document.querySelector('.scene-canvas')?.dataset.nasaHostPositions ?? '')).split(',').map(Number).filter(Number.isFinite);
  for (let index = 0; index + 2 < hostValues.length; index += 3) galacticOccupiedPixels.push(projectGuide(hostValues.slice(index, index + 3)));
  const guidePixel = galacticPlaneReference.map((point) => projectGuide(point)).find((point) => point.x > 40 && point.x < 1400 && point.y > 40 && point.y < 920 && point.z > -1 && point.z < 1 && galacticOccupiedPixels.every((other) => Math.hypot(other.x - point.x, other.y - point.y) > 30));
  if (!guidePixel) throw new Error('No unobscured Galactic plane guide vertex could be projected for interaction validation.');
  await page.mouse.move(guidePixel.x, guidePixel.y);
  await page.waitForTimeout(300);
  const guideHover = await page.evaluate(() => ({ hoverKey: document.querySelector('.scene-canvas')?.dataset.hoverKey, tooltipHidden: document.querySelector('.scene-object-tooltip')?.hidden }));
  await page.mouse.click(guidePixel.x, guidePixel.y);
  await page.waitForTimeout(300);
  check('definitional Galactic guides ignore hover and activation: no tooltip, no inspector, unchanged state', guideHover.hoverKey === undefined && guideHover.tooltipHidden === true && await page.locator('.gaia-inspector').count() === 0 && page.url() === galacticFrameUrl, { pixel: guidePixel, hover: guideHover });
  await page.getByRole('button', { name: 'Observe from Barnard’s Star' }).click();
  await page.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.gaiaObserver === 'barnard');
  await ready(page, 'neighbourhood');
  check('Barnard observer keeps the observer-invariant b = 0 circle but hides the Sun-defined centre marker with disclosure', await page.evaluate(() => {
    const data = document.querySelector('.scene-canvas')?.dataset;
    return data?.galacticFrame === 'on' && data?.galacticCentreRendered === 'hidden-observer' && data?.galacticPlaneCircle?.split('|').length === 128;
  }) && page.url().includes('gaiaObserver=barnard&galacticFrame=1') && await page.locator('.expedition-disclosure', { hasText: /derived Galactic frame guides/ }).isVisible() && await page.locator('.scene-context', { hasText: /derived Galactic plane guide/ }).isVisible());
  await shot(page, 'desktop-gaia-barnard-galactic');
  await page.getByText('Catalogue & distance method', { exact: true }).click();
  // The native details opens before React's onToggle state mounts the fixed survey.
  await page.locator('.gaia-method[open] .gaia-survey-context').waitFor();
  const shiftedSurveyPoints = await page.locator('.gaia-survey-selection-point').evaluateAll((elements) => elements.map((element) => ({ sourceId: element.getAttribute('data-source-id'), x: Number(element.getAttribute('cx')), y: Number(element.getAttribute('cy')) })));
  const surveyMismatchIndex = shiftedSurveyPoints.findIndex((point, index) => JSON.stringify(point) !== JSON.stringify(surveyPoints[index]));
  check('Gaia survey figure keeps identical J2016.0 source IDs and Hammer coordinates after time and observer changes', shiftedSurveyPoints.length === surveyPoints.length && surveyMismatchIndex === -1, {
    initialCount: surveyPoints.length,
    shiftedCount: shiftedSurveyPoints.length,
    firstMismatch: surveyMismatchIndex < 0 ? null : { index: surveyMismatchIndex, expected: surveyPoints[surveyMismatchIndex], actual: shiftedSurveyPoints[surveyMismatchIndex] },
  });
  await page.getByRole('button', { name: 'Close catalogue and distance method' }).click();
  await page.getByRole('button', { name: 'Return to the Sun observer' }).click();
  await page.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.gaiaObserver === 'sun');
  await ready(page, 'neighbourhood');
  check('return to the Sun observer restores the centre guide under the unchanged overlay', await page.evaluate(() => document.querySelector('.scene-canvas')?.dataset.galacticCentreRendered === 'visible'));
  await page.getByRole('button', { name: 'Hide the Galactic frame guides' }).click();
  await page.waitForFunction(() => !document.querySelector('.scene-canvas')?.dataset.galacticFrame);
  check('Galactic frame toggle-off removes the overlay state, diagnostics, and exact-link parameter on the same canvas', !page.url().includes('galacticFrame') && await page.evaluate(() => {
    const data = document.querySelector('.scene-canvas')?.dataset;
    return window.__galacticFrameCanvas === document.querySelector('.scene-canvas canvas') && data?.galacticFrame === undefined && data?.galacticCentreRaDeg === undefined && data?.galacticPlaneCircle === undefined;
  }));

  await page.getByRole('button', { name: 'Plot course for TRAPPIST-1' }).click();
  await ready(page, 'system');
  check('golden path arrives at the real TRAPPIST-1 system', await page.evaluate(() => window.__OTHER_WORLDS__?.planet === 'TRAPPIST-1 e'));
  check('explicit system arrival removes the previous place’s boundary cue and intent state', await page.locator('.scene-boundary-cue').evaluate((element) => element.hidden && getComputedStyle(element).display === 'none') && await page.locator('.scene-canvas').getAttribute('data-boundary-state') === 'idle');
  check('golden-path system back action returns to nearby suns', await page.getByRole('button', { name: 'Back to nearby suns' }).isVisible());
  await page.getByRole('button', { name: 'Approach TRAPPIST-1 e' }).click();
  await ready(page, 'planet');
  await page.getByRole('button', { name: 'Look back toward home' }).click();
  await ready(page, 'lookback');
  check('look-back preserves the selected host and exact route state', page.url().includes('planet=TRAPPIST-1+e') && page.url().includes('view=lookback') && await page.locator('.home-marker').isVisible());
  check('look-back discloses a schematic rather than observed view', await page.getByText('Schematic look-back · archive direction · distance compressed · not an observed view', { exact: true }).isVisible());
  await shot(page, 'desktop-lookback');
  performance.lookback = await page.evaluate(() => ({ ...window.__OTHER_WORLDS__ }));

  await page.getByRole('button', { name: 'Resume TRAPPIST-1 e' }).click();
  await ready(page, 'planet');
  check('resume returns to the same world portrait', await page.evaluate(() => window.__OTHER_WORLDS__?.planet === 'TRAPPIST-1 e'));
  await page.getByRole('button', { name: 'Look back toward home' }).click();
  await ready(page, 'lookback');
  await page.getByRole('button', { name: 'Return to Earth', exact: true }).click();
  await ready(page, 'earth');
  check('return home clears the remote destination without reloading the renderer', await page.evaluate(() => window.__OTHER_WORLDS__?.planet === null));
  await page.getByRole('button', { name: 'Explore the exoplanet atlas' }).click();
  await ready(page, 'atlas');
  check('atlas renders all real systems', await page.evaluate(() => window.__OTHER_WORLDS__?.systems === 4865 && window.__OTHER_WORLDS__?.planets === 6473));
  await noOverflow(page, 'desktop atlas');
  await shot(page, 'desktop-atlas');
  performance.atlas = await page.evaluate(() => ({ ...window.__OTHER_WORLDS__, resources: performance.getEntriesByType('resource').length, transferBytes: performance.getEntriesByType('resource').reduce((sum, entry) => sum + (entry.transferSize || 0), 0) }));
  const journeysTrigger = page.getByRole('button', { name: 'Follow a curated journey' });
  await journeysTrigger.click();
  await page.getByRole('dialog').waitFor();
  check('curated journeys expose seven real TRAPPIST-1 stops', await page.locator('.journey-list article').first().locator('.journey-stops button').count() === 7);
  await page.keyboard.press('Shift+Tab');
  check('curated journey dialog contains reverse keyboard focus', await page.evaluate(() => Boolean(document.querySelector('.journeys-panel')?.contains(document.activeElement))));
  await shot(page, 'desktop-journeys');
  await page.keyboard.press('Escape');
  check('closing journeys restores trigger focus', await journeysTrigger.evaluate((element) => document.activeElement === element));

  await exerciseDiscoveryMap(page, 'desktop Atlas', { thorough: true, capturePrefix: 'desktop-discovery' });
  await exerciseConstellationsStory(page, 'desktop', { capturePrefix: 'desktop-story' });
  await exerciseMovingSkyStory(page, 'desktop', { capturePrefix: 'desktop-moving-sky' });
  await exerciseLookingBackStory(page, 'desktop', { capturePrefix: 'desktop-looking-back' });
  await exerciseYouAreHereStory(page, 'desktop', { capturePrefix: 'desktop-you-are-here' });
  await exerciseWorldStory(page, 'desktop', { capturePrefix: 'desktop-world-story' });

  await page.getByLabel('Search planets or host stars').fill('TRAPPIST-1 e');
  await page.locator('.search-results button').filter({ hasText: 'TRAPPIST-1 e' }).first().click();
  await ready(page, 'system');
  check('search selects the real planetary system', await page.evaluate(() => window.__OTHER_WORLDS__?.planet === 'TRAPPIST-1 e'));
  check('system URL is shareable', page.url().includes('planet=TRAPPIST-1+e') && page.url().includes('view=system'), page.url());
  check('all seven TRAPPIST-1 worlds have DOM alternatives', await page.locator('.sibling-rail button').count() === 7);
  check('TRAPPIST-1 keeps its measured single-star context and archive orbit', await page.locator('.scene-canvas').evaluate((element) => element.dataset.systemArchitecture === 'single-star' && element.dataset.systemStarCount === '1' && element.dataset.systemCircumbinary === 'false' && element.dataset.systemCompanionGeometry === 'NONE' && element.dataset.systemSelectedOrbitBasis === 'MEASURED' && element.dataset.systemSelectedOrbitAu === '0.02925') && await page.getByText('One star. 7 catalogued worlds.', { exact: true }).isVisible());
  await shot(page, 'desktop-system');
  const trappistHome = await page.locator('.scene-canvas').evaluate((element) => ({ ...element.dataset }));
  const homeDirection = trappistHome.systemHomeDirection?.split(',').map(Number) ?? [];
  const homeDisplay = trappistHome.systemHomeDisplay?.split(',').map(Number) ?? [];
  const homeDisplayRadius = Math.max(10, Number(trappistHome.fitRadius) * 1.35);
  check('TRAPPIST-1 home geometry exactly reverses preserved NASA RA/Dec and retains published sy_dist', trappistHome.systemHomeStatus === 'ready' && Number(trappistHome.systemHomeDistancePc) === trappistArchive.sy_dist && homeDirection.length === 3 && homeDirection.every((value, index) => Math.abs(value - trappistHomeDirection[index]) < 1e-12) && homeDisplay.every((value, index) => Math.abs(value - trappistHomeDirection[index] * homeDisplayRadius) < 1e-10), { expectedDirection: trappistHomeDirection, sourceDistance: trappistArchive.sy_dist, trappistHome });
  const trappistHomeCue = await wayfindingLayout(page, 'desktop TRAPPIST-1 Sunward direction', 'offscreen');
  check('Sunward cue labels the published Earth–system distance without claiming an observed sky', trappistHomeCue.homeTarget === 'Sun' && trappistHomeCue.homeLabel.includes(`${trappistArchive.sy_dist.toFixed(2)} pc`) && trappistHomeCue.homeTitle.includes('published Earth–system value') && trappistHomeCue.homeTitle.includes('not an observed sky'), trappistHomeCue);
  await shot(page, 'desktop-system-home-offscreen');
  const systemHoverTarget = await projectedNamedPoint(page, 'systemPlanetPositions', 'TRAPPIST-1 e');
  const systemHover = await hoverTarget(page, systemHoverTarget, 'planet:TRAPPIST-1 e', 'System planet');
  check('system hover identifies the selected world without claiming an observed phase', systemHover.data.hoverActionable === 'true' && systemHover.tooltip.includes('TRAPPIST-1 e') && systemHover.tooltip.includes('archive orbit fields') && systemHover.tooltip.includes('illustrative phase'), systemHover.tooltip);
  const systemSibling = page.getByRole('button', { name: 'TRAPPIST-1 e. Archive orbit fields; illustrative phase.', exact: true });
  await systemSibling.focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  check('system sibling control provides exact keyboard identity and visible focus', await systemSibling.evaluate((element) => document.activeElement === element && element.matches(':focus-visible') && getComputedStyle(element).outlineStyle !== 'none' && element.getAttribute('aria-pressed') === 'true'));
  await shot(page, 'desktop-system-hover');
  await page.mouse.move(0, 0);
  await page.waitForFunction(() => document.querySelector('.scene-object-tooltip')?.hidden);

  await page.evaluate(() => { window.__systemMemoryCanvas = document.querySelector('.scene-canvas canvas'); });
  const beforeSystemExplore = await framingSnapshot(page);
  await page.mouse.move(1100, 450);
  await page.mouse.wheel(0, 280);
  await page.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.cameraTravel === 'receding', null, { timeout: 2500 });
  check('wheel recession is labelled as display movement, never a physical altitude', (await page.locator('.scene-range-cue > span').textContent())?.startsWith('Receding ·') && !(await page.locator('.scene-range-cue > span').textContent())?.match(/\b(?:km|au|pc)\b/i));
  await ready(page, 'system');
  await page.mouse.move(1050, 450);
  await page.mouse.down();
  await page.mouse.move(1110, 500, { steps: 8 });
  await page.waitForFunction(() => document.querySelector('.app')?.dataset.sceneManipulation === 'active');
  await page.waitForTimeout(650);
  const manipulatingSystem = await page.evaluate(() => {
    const style = (selector) => getComputedStyle(document.querySelector(selector));
    return {
      rootState: document.querySelector('.app')?.dataset.sceneManipulation,
      sceneState: document.querySelector('.scene-canvas')?.dataset.manipulation,
      view: document.querySelector('.app')?.dataset.view,
      sameCanvas: window.__systemMemoryCanvas === document.querySelector('.scene-canvas canvas'),
      paragraphVisibility: style('.world-intro > p').visibility,
      actionsVisibility: style('.system-actions').visibility,
      railVisibility: style('.sibling-rail').visibility,
      titleTransform: style('.world-intro h1').transform,
    };
  });
  check('held system drag recedes narrative and secondary chrome without restoring early or replacing the place', manipulatingSystem.rootState === 'active' && manipulatingSystem.sceneState === 'active' && manipulatingSystem.view === 'system' && manipulatingSystem.sameCanvas && manipulatingSystem.paragraphVisibility === 'hidden' && manipulatingSystem.actionsVisibility === 'hidden' && manipulatingSystem.railVisibility === 'hidden' && manipulatingSystem.titleTransform !== 'none', manipulatingSystem);
  await shot(page, 'desktop-system-manipulating');
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelector('.app')?.dataset.sceneManipulation === 'rest', null, { timeout: 15_000 });
  check('system context restores at rest on the same canvas before portrait departure', await page.locator('.world-intro > p').isVisible() && await page.locator('.system-actions').isVisible() && await page.locator('.sibling-rail').isVisible() && await page.evaluate(() => window.__OTHER_WORLDS__?.view === 'system' && window.__systemMemoryCanvas === document.querySelector('.scene-canvas canvas') && document.querySelector('.scene-canvas')?.dataset.manipulation === 'rest'));
  await ready(page, 'system');
  // The 100 ms diagnostic can precede the actual departure click while exponential damping is still moving.
  // Compare the return with a genuinely settled pose; retain the strict 0.0001-unit restoration contract.
  await page.evaluate(() => { window.__systemMemorySettleReference = null; });
  await page.waitForFunction(() => {
    const scene = document.querySelector('.scene-canvas');
    if (!scene || scene.dataset.cameraTransitioning !== 'false') return false;
    const current = scene.dataset.cameraPose?.split(',').map(Number);
    if (!current || current.length !== 6 || current.some((value) => !Number.isFinite(value))) return false;
    const previous = window.__systemMemorySettleReference;
    window.__systemMemorySettleReference = current;
    return previous && current.every((value, index) => Math.abs(value - previous[index]) < 0.000001);
  }, null, { polling: 120, timeout: 15000 });
  const exploredSystemPose = await framingSnapshot(page);
  check('system exploration changes the live camera before portrait departure', !sameCameraPose(beforeSystemExplore, exploredSystemPose) && exploredSystemPose.transitioning === 'false', { before: beforeSystemExplore, explored: exploredSystemPose });
  await shot(page, 'desktop-system-explored-home');
  await page.getByRole('button', { name: 'Approach TRAPPIST-1 e' }).click();
  await ready(page, 'planet');
  await page.getByRole('button', { name: 'Back to the system' }).click();
  await ready(page, 'system');
  const restoredSystemPose = await framingSnapshot(page);
  check('portrait return restores the custom system position, target, projection, and same canvas', sameCameraPose(exploredSystemPose, restoredSystemPose, 0.0001) && await page.locator('.scene-canvas').getAttribute('data-camera-restored') === 'true' && await page.evaluate(() => window.__systemMemoryCanvas === document.querySelector('.scene-canvas canvas')), { explored: exploredSystemPose, restored: restoredSystemPose });
  await shot(page, 'desktop-system-memory-restored');

  await page.getByRole('button', { name: 'Approach TRAPPIST-1 e' }).click();
  await ready(page, 'planet');
  await shot(page, 'desktop-planet');
  performance.planet = await page.evaluate(() => ({ ...window.__OTHER_WORLDS__ }));
  await exerciseEarthComparison(page, 'desktop ordinary world', { capturePrefix: 'desktop' });
  await page.getByRole('button', { name: 'Inspect the evidence' }).click();
  await page.getByRole('dialog').waitFor();
  check('measured evidence names its NASA source fields', await page.getByText('NASA pscomppars.pl_rade', { exact: true }).isVisible());
  check('source uncertainty is displayed without false precision', await page.getByText('0.92 (+0.013 / -0.012) R⊕', { exact: true }).isVisible());
  check('per-parameter publication link is actionable', await page.getByRole('link', { name: 'Agol et al. 2021' }).first().getAttribute('href') === 'https://ui.adsabs.harvard.edu/abs/2021PSJ.....2....1A/abstract');
  const { readFile } = await import('node:fs/promises');
  const jsonDownloadEvent = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Raw JSON' }).click();
  const jsonDownload = await jsonDownloadEvent;
  const exportedJson = JSON.parse(await readFile(await jsonDownload.path(), 'utf8'));
  check('raw JSON download reproduces source values and provenance', jsonDownload.suggestedFilename() === 'trappist-1-e-raw.json' && exportedJson.row.pl_rade === 0.92 && exportedJson.row.pl_radeerr1 === 0.013 && Boolean(exportedJson.baseSnapshot.query));
  const csvDownloadEvent = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Raw CSV' }).click();
  const csvDownload = await csvDownloadEvent;
  const exportedCsv = await readFile(await csvDownload.path(), 'utf8');
  check('raw CSV download retains measurement and uncertainty fields', exportedCsv.includes('pl_radeerr1') && exportedCsv.includes('0.92'));
  await page.locator('.evidence-panel').evaluate((element) => { element.scrollTop = 0; });
  await shot(page, 'desktop-evidence');
  await page.getByRole('button', { name: /^DERIVED/ }).click();
  check('derived evidence exposes calculation', await page.getByText('g = 9.80665 × pl_bmasse / pl_rade²', { exact: true }).isVisible());
  await page.getByRole('button', { name: /^IMAGINED/ }).click();
  check('imagined evidence disclaims observation', await page.getByText('Artistic reconstruction. No observed surface map or cloud pattern is implied.', { exact: true }).isVisible());
  await page.keyboard.press('Escape');
  check('evidence closes with Escape', await page.getByRole('dialog').count() === 0);

  const canvas = page.locator('.scene-canvas canvas');
  await canvas.hover({ position: { x: 1040, y: 420 } });
  await page.mouse.move(1040, 420);
  await page.mouse.down();
  await page.mouse.move(1110, 455, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  check('direct camera manipulation remains on the world canvas and updates URL state', /az=/.test(page.url()) && /el=/.test(page.url()), page.url());
  const sharedUrl = page.url();
  await page.reload({ waitUntil: 'networkidle' });
  await ready(page, 'planet');
  check('deep link reopens the same world and camera', page.url() === sharedUrl && await page.evaluate(() => window.__OTHER_WORLDS__?.planet === 'TRAPPIST-1 e'));

  const worldUrl = page.url();
  check('Studio is absent as a destination and no manual designer controls remain', await page.getByRole('button', { name: 'Studio', exact: true }).count() === 0 && await page.getByRole('slider').count() === 0);
  const shareTrigger = page.locator('.planet-actions').getByRole('button', { name: 'Share this world' });
  await page.evaluate(() => {
    window.__otherWorldsToBlob = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (callback) { callback(null); };
  });
  await shareTrigger.click();
  await page.getByText('PNG composition was interrupted.').waitFor();
  check('Share PNG failure is explicit and recoverable', await page.getByRole('button', { name: 'Try this template again' }).isVisible() && page.url().includes('share=portrait'));
  await page.evaluate(() => {
    HTMLCanvasElement.prototype.toBlob = window.__otherWorldsToBlob;
    delete window.__otherWorldsToBlob;
  });
  await page.getByRole('button', { name: 'Try this template again' }).click();
  await page.locator('.share-preview img').waitFor({ timeout: 45_000 });
  check('Share opens as a contextual dialog with a live Portrait preview', await page.getByRole('dialog').isVisible() && await page.locator('.share-preview').getAttribute('data-template') === 'portrait');
  check('Share offers exactly three finished templates and no customization sliders', await page.locator('.share-template-picker > button').count() === 3 && await page.getByRole('slider').count() === 0);
  await shot(page, 'desktop-share-portrait');

  const pngSizes = { portrait: [1800, 2250], 'field-note': [2400, 1800], 'orbital-study': [2200, 2200] };
  let exactPortrait = '';
  for (const template of ['portrait', 'field-note', 'orbital-study']) {
    if (template !== 'portrait') {
      await page.locator('.share-template-picker > button').filter({ hasText: template === 'field-note' ? 'Field Note' : 'Orbital Study' }).click();
      await page.locator(`.share-preview[data-template="${template}"] img`).waitFor({ timeout: 45_000 });
      await shot(page, `desktop-share-${template}`);
    }
    await page.locator('.share-actions').getByRole('button', { name: 'Copy exact link' }).click();
    const clipboard = await page.evaluate(() => navigator.clipboard.readText());
    check(`${template}: copy exact link preserves world, camera, and template`, clipboard === page.url() && clipboard.includes(`share=${template}`) && clipboard.includes('az=') && clipboard.includes('el='), { clipboard, current: page.url() });
    if (template === 'portrait') exactPortrait = clipboard;
    const downloadEvent = page.waitForEvent('download', { timeout: 45_000 });
    await page.getByRole('button', { name: 'Download PNG' }).click();
    const download = await downloadEvent;
    const exportPath = path.join(evidenceDir, `share-trappist-1-e-${template}.png`);
    await download.saveAs(exportPath);
    const bytes = await readFile(exportPath);
    const [width, height] = pngSizes[template];
    check(`${template}: actual high-resolution PNG download has correct dimensions and content`, download.suggestedFilename() === `trappist-1-e-${template}.png` && bytes.subarray(1, 4).toString() === 'PNG' && bytes.readUInt32BE(16) === width && bytes.readUInt32BE(20) === height && bytes.length > 50_000, { bytes: bytes.length, filename: download.suggestedFilename(), width, height });
  }

  await page.keyboard.press('Escape');
  check('Share closes with Escape back to the same world and camera', await page.getByRole('dialog').count() === 0 && page.url() === worldUrl, { before: worldUrl, after: page.url() });
  check('closing Share restores trigger focus', await shareTrigger.evaluate((element) => document.activeElement === element));
  await page.goto(exactPortrait, { waitUntil: 'networkidle' });
  await ready(page, 'planet');
  await page.locator('.share-preview[data-template="portrait"] img').waitFor({ timeout: 45_000 });
  check('exact copied link reopens Share with its selected template', page.url() === exactPortrait && await page.locator('.share-template-picker > button').filter({ hasText: 'Portrait' }).getAttribute('aria-pressed') === 'true');
  await page.keyboard.press('Escape');
  await page.goto(`${base}/?planet=TRAPPIST-1+e&view=planet&mode=studio&az=0&el=0.08&exp=0.85&comp=left&crop=square`, { waitUntil: 'networkidle' });
  await ready(page, 'planet');
  await page.locator('.share-preview[data-template="portrait"] img').waitFor({ timeout: 45_000 });
  check('legacy Studio deep link migrates to Portrait with no designer controls', await page.getByRole('dialog').isVisible() && await page.getByRole('slider').count() === 0 && await page.getByRole('button', { name: 'Studio', exact: true }).count() === 0);
  await page.locator('.share-actions').getByRole('button', { name: 'Copy exact link' }).click();
  const migratedLink = await page.evaluate(() => navigator.clipboard.readText());
  check('migrated exact link removes all legacy Studio parameters', migratedLink.includes('share=portrait') && !/mode=studio|exp=|comp=|crop=/.test(migratedLink), migratedLink);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Back to the system' }).click();
  await ready(page, 'system');
  check('system view contains a seven-world orbital fingerprint', await page.locator('.orbital-fingerprint svg').isVisible() && await page.locator('.orbital-fingerprint [data-planet]').count() === 7);
  await page.getByRole('button', { name: 'Back to nearby suns' }).click();
  await ready(page, 'neighbourhood');
  check('originless legacy world links return to the golden journey', page.url().includes('view=neighbourhood'));
  await page.getByRole('button', { name: 'Open the full exoplanet atlas' }).click();
  await ready(page, 'atlas');
  await page.getByRole('button', { name: 'Rocky', exact: true }).click();
  check('filter produces a bounded real result set', await page.locator('.search-results li').count() > 0);
  await page.getByLabel('Search planets or host stars').fill('no-such-world-000');
  check('empty search has a working recovery state', await page.getByText('No worlds match this view.').isVisible());
  await page.getByRole('button', { name: 'Clear search and filters' }).click();
  check('empty-state recovery clears search', await page.getByLabel('Search planets or host stars').inputValue() === '');

  await page.getByLabel('Search planets or host stars').fill('Kepler-16 b');
  await page.locator('.search-results button').filter({ hasText: 'Kepler-16 b' }).first().click();
  await ready(page, 'system');
  check('atlas arrival selects the real Kepler-16 b circumbinary system', await page.evaluate(() => window.__OTHER_WORLDS__?.planet === 'Kepler-16 b') && page.url().includes('planet=Kepler-16+b') && page.url().includes('from=atlas'));
  const binaryArchitecture = await page.locator('.scene-canvas').evaluate((element) => ({ ...element.dataset }));
  check('Kepler-16 separates measured architecture and planet orbit from imagined companion geometry', binaryArchitecture.systemArchitecture === 'circumbinary' && binaryArchitecture.systemStarCount === '2' && binaryArchitecture.systemCircumbinary === 'true' && binaryArchitecture.systemCompanionGeometry === 'IMAGINED' && binaryArchitecture.systemSelectedOrbitBasis === 'MEASURED' && binaryArchitecture.systemSelectedOrbitAu === '0.7048' && binaryArchitecture.systemDisplayScale === '1' && binaryArchitecture.systemDisplayOffsetY === '0' && binaryArchitecture.systemHostDisplay === '-1.2,0,0' && binaryArchitecture.systemCompanionDisplay === '1.2,0,0' && await page.getByText('Two stars. Kepler-16 b orbits the binary.', { exact: true }).isVisible() && await page.getByText('Archive planet orbit · compressed radii · companion marker, separation & phases imagined', { exact: true }).isVisible(), binaryArchitecture);
  const desktopSystemFraming = await framingSnapshot(page);
  const desktopSystemOrbit = projectedOrbit(desktopSystemFraming, 3.8 + Math.log1p(0.7048) * 5);
  check('desktop exoplanet Fit contains the whole archive-derived display orbit in the safe frame', insideFrame(desktopSystemOrbit, desktopSystemFraming.frame) && desktopSystemFraming.centerHit === 'CANVAS' && Math.abs(Math.hypot(...desktopSystemFraming.position) - desktopSystemFraming.fitDistance) < 0.001, { ...desktopSystemFraming, orbit: desktopSystemOrbit });
  await noOverflow(page, 'desktop circumbinary system');
  await shot(page, 'desktop-system-circumbinary');
  await page.evaluate(() => { window.__systemArchitectureCanvas = document.querySelector('.scene-canvas canvas'); });
  performance.circumbinarySystem = await page.evaluate(() => ({ ...window.__OTHER_WORLDS__ }));
  await page.getByRole('button', { name: 'Approach Kepler-16 b' }).click();
  await ready(page, 'planet');
  const keplerApproach = await page.evaluate(() => ({ planet: window.__OTHER_WORLDS__?.planet, sameCanvas: window.__systemArchitectureCanvas === document.querySelector('.scene-canvas canvas'), dataset: { ...document.querySelector('.scene-canvas')?.dataset } }));
  check('Kepler-16 approach retains the selected world, clears system-only diagnostics, and preserves the canvas', keplerApproach.planet === 'Kepler-16 b' && keplerApproach.sameCanvas && keplerApproach.dataset.systemArchitecture === undefined && keplerApproach.dataset.systemCompanionDisplay === undefined && keplerApproach.dataset.systemDisplayScale === undefined, keplerApproach);
  await page.getByRole('button', { name: 'Back to the system' }).click();
  await ready(page, 'system');
  const keplerReturn = await page.evaluate(() => ({ sameCanvas: window.__systemArchitectureCanvas === document.querySelector('.scene-canvas canvas'), dataset: { ...document.querySelector('.scene-canvas')?.dataset } }));
  check('return from the portrait restores the same circumbinary context, exact orbit, and canvas', keplerReturn.sameCanvas && keplerReturn.dataset.systemArchitecture === 'circumbinary' && keplerReturn.dataset.systemCompanionGeometry === 'IMAGINED' && keplerReturn.dataset.systemSelectedOrbitAu === '0.7048' && keplerReturn.dataset.systemHostDisplay === '-1.2,0,0' && keplerReturn.dataset.systemCompanionDisplay === '1.2,0,0', keplerReturn);
  await page.goto(`${base}/?planet=PH1+b&view=system&from=atlas`, { waitUntil: 'networkidle' });
  await ready(page, 'system');
  const genericMultiStar = await page.locator('.scene-canvas').evaluate((element) => ({ ...element.dataset }));
  check('generic multi-star circumbinary rows never expose an unbuilt companion', genericMultiStar.systemArchitecture === 'multi-star' && genericMultiStar.systemStarCount === '4' && genericMultiStar.systemCircumbinary === 'true' && genericMultiStar.systemCompanionGeometry === 'NONE' && genericMultiStar.systemHostDisplay === '0,0,0' && genericMultiStar.systemCompanionDisplay === undefined && await page.getByText('Archive reports 4 bound stars. Companion geometry is not reconstructed.', { exact: true }).isVisible(), genericMultiStar);
  await page.goto(`${base}/?planet=SPECULOOS-3+b&view=system&from=atlas`, { waitUntil: 'networkidle' });
  await ready(page, 'system');
  const unknownHome = await page.locator('.scene-canvas').evaluate((element) => ({ ...element.dataset }));
  check('real incomplete NASA geometry stays explicitly unknown with no Sunward vector or distance', unknownHome.systemHomeStatus === 'unknown' && unknownHome.systemHomeDirection === undefined && unknownHome.systemHomeDistancePc === undefined && unknownHome.systemHomeDisplay === undefined && unknownHome.homeDistancePc === undefined && unknownHome.homeCueState === 'unknown', unknownHome);
  const unknownHomeCue = await wayfindingLayout(page, 'desktop unknown home geometry', 'unknown');
  check('unknown home cue explains the missing archive fields instead of inventing a marker', unknownHomeCue.arrowHidden && unknownHomeCue.homeLabel.includes('Home direction unknown') && unknownHomeCue.homeTitle.includes('no Sunward marker is invented'), unknownHomeCue);
  await shot(page, 'desktop-system-home-unknown');
  await desktop.close();

  const keyboardJourney = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  const keyboardPage = await keyboardJourney.newPage();
  watch(keyboardPage, 'keyboard-journey');
  await keyboardPage.goto(`${base}/?view=neighbourhood`, { waitUntil: 'networkidle' });
  await ready(keyboardPage, 'neighbourhood');
  await keyboardPage.getByText('Catalogue & distance method', { exact: true }).click();
  const hostSelector = keyboardPage.getByLabel('Visit a NASA host');
  check('every independent NASA host has a keyboard-selectable navigation alternative', await hostSelector.locator('option').count() === 97 && await hostSelector.locator('option[value="TRAPPIST-1"]').count() === 1);
  await hostSelector.selectOption('TRAPPIST-1');
  await ready(keyboardPage, 'system');
  const hostDestination = await keyboardPage.evaluate(() => ({ planet: window.__OTHER_WORLDS__?.planet, host: document.querySelector('.world-intro h1')?.textContent }));
  check('NASA host selector travels to the chosen real system without canvas picking', hostDestination.planet === 'TRAPPIST-1 b' && hostDestination.host === 'TRAPPIST-1' && keyboardPage.url().includes('planet=TRAPPIST-1+b') && await keyboardPage.locator('.sibling-rail button').count() === 7, hostDestination);
  await shot(keyboardPage, 'desktop-keyboard-host-system');
  await keyboardJourney.close();

  const tall = await browser.newContext({ viewport: { width: 1160, height: 1348 }, deviceScaleFactor: 1 });
  const tallPage = await tall.newPage();
  watch(tallPage, 'tall-frame');
  await tallPage.goto(base, { waitUntil: 'networkidle' });
  await ready(tallPage, 'earth');
  const tallEarthFraming = await framingSnapshot(tallPage);
  const tallEarthBounds = projectedSphere(tallEarthFraming, 2.055);
  check('owner tall-frame cold start keeps the actual Earth globe inside the usable viewport', insideFrame(tallEarthBounds, tallEarthFraming.frame) && tallEarthFraming.centerHit === 'CANVAS', { ...tallEarthFraming, globe: tallEarthBounds });
  await noOverflow(tallPage, 'owner tall-frame Earth');
  await shot(tallPage, 'tall-earth');
  await tallPage.evaluate(() => { window.__tallFramingCanvas = document.querySelector('.scene-canvas canvas'); });
  await tallPage.mouse.move((tallEarthFraming.frame.left + tallEarthFraming.frame.right) / 2, (tallEarthFraming.frame.top + tallEarthFraming.frame.bottom) / 2);
  await tallPage.mouse.wheel(0, 360);
  await tallPage.waitForTimeout(400);
  const tallBeforeResize = await framingSnapshot(tallPage);
  await tallPage.setViewportSize({ width: 1440, height: 960 });
  await tallPage.waitForTimeout(300);
  const tallAfterResize = await framingSnapshot(tallPage);
  check('resize preserves an explored camera pose and canvas while updating only its safe projection', tallBeforeResize.position.every((value, index) => Math.abs(value - tallAfterResize.position[index]) < 0.000001) && tallBeforeResize.target.every((value, index) => Math.abs(value - tallAfterResize.target[index]) < 0.000001) && await tallPage.evaluate(() => window.__tallFramingCanvas === document.querySelector('.scene-canvas canvas')), { before: tallBeforeResize, after: tallAfterResize });
  await tallPage.setViewportSize({ width: 1160, height: 1348 });
  await tallPage.goto(`${base}/?view=solar`, { waitUntil: 'networkidle' });
  await ready(tallPage, 'solar');
  const tallSolarFraming = await framingSnapshot(tallPage);
  const tallSolarOrbit = projectedOrbit(tallSolarFraming, tallSolarFraming.fitRadius - 1.2);
  check('owner tall-frame Solar Fit contains the complete outer display orbit', insideFrame(tallSolarOrbit, tallSolarFraming.frame) && tallSolarFraming.centerHit === 'CANVAS', { ...tallSolarFraming, orbit: tallSolarOrbit });
  await noOverflow(tallPage, 'owner tall-frame Solar System');
  await shot(tallPage, 'tall-solar');
  await tallPage.goto(`${base}/?planet=Kepler-16+b&view=system&from=atlas`, { waitUntil: 'networkidle' });
  await ready(tallPage, 'system');
  const tallSystemFraming = await framingSnapshot(tallPage);
  const tallSystemOrbit = projectedOrbit(tallSystemFraming, 3.8 + Math.log1p(0.7048) * 5);
  check('owner tall-frame exoplanet Fit contains the complete archive-derived display orbit', insideFrame(tallSystemOrbit, tallSystemFraming.frame) && await tallPage.locator('.scene-canvas').evaluate((element) => element.dataset.systemDisplayScale === '1' && element.dataset.systemDisplayOffsetY === '0'), { ...tallSystemFraming, orbit: tallSystemOrbit });
  await noOverflow(tallPage, 'owner tall-frame circumbinary system');
  await shot(tallPage, 'tall-system-circumbinary');
  await tall.close();

  const mobile = await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const phone = await mobile.newPage();
  watch(phone, 'mobile');
  await phone.goto(base, { waitUntil: 'networkidle' });
  await ready(phone, 'earth');
  const mobileEarthFraming = await framingSnapshot(phone);
  const mobileEarthBounds = projectedSphere(mobileEarthFraming, 2.055);
  check('mobile Earth fits its actual globe inside the usable stage', insideFrame(mobileEarthBounds, mobileEarthFraming.frame) && mobileEarthFraming.centerHit === 'CANVAS', { ...mobileEarthFraming, globe: mobileEarthBounds });
  await phone.evaluate(() => { window.__mobileFramingCanvas = document.querySelector('.scene-canvas canvas'); });
  const touchX = (mobileEarthFraming.frame.left + mobileEarthFraming.frame.right) / 2;
  const touchY = (mobileEarthFraming.frame.top + mobileEarthFraming.frame.bottom) / 2;
  const touch = await mobile.newCDPSession(phone);
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: touchX - 25, y: touchY, id: 1 }, { x: touchX + 25, y: touchY, id: 2 }] });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: touchX - 55, y: touchY, id: 1 }, { x: touchX + 55, y: touchY, id: 2 }] });
  await phone.waitForTimeout(250);
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await touch.detach();
  await phone.waitForTimeout(300);
  const mobileEarthPinched = await framingSnapshot(phone);
  check('mobile two-finger pinch changes Earth zoom continuously on the same canvas', Math.abs(Math.hypot(...mobileEarthPinched.position) - Math.hypot(...mobileEarthFraming.position)) > 0.05 && await phone.evaluate(() => window.__mobileFramingCanvas === document.querySelector('.scene-canvas canvas')), { before: mobileEarthFraming.position, after: mobileEarthPinched.position });
  await phone.getByRole('button', { name: 'Fit Earth' }).click();
  await phone.waitForTimeout(1800);
  const mobileEarthFitted = await framingSnapshot(phone);
  check('mobile Fit Earth restores the whole globe with a 44px touch target', Math.abs(Math.hypot(...mobileEarthFitted.position) - mobileEarthFitted.fitDistance) < 0.001 && mobileEarthFitted.transitioning === 'false' && await phone.getByRole('button', { name: 'Fit Earth' }).evaluate((element) => element.getBoundingClientRect().height >= 44), mobileEarthFitted);
  await noOverflow(phone, 'mobile Earth');
  check('mobile opens on Earth with its primary departure action', await phone.getByRole('button', { name: 'Leave Earth' }).isVisible());
  await shot(phone, 'mobile-earth');
  await phone.getByRole('button', { name: 'Meet the ISS' }).click();
  await phone.waitForFunction((epoch) => document.querySelector('.scene-canvas')?.dataset.issEpoch === epoch, iss.selection.defaultEpoch);
  await phone.getByRole('button', { name: 'Next 10 minutes' }).click();
  await phone.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.issEpoch === '2026-11-27T09:39:25.185Z');
  await noOverflow(phone, 'mobile ISS expedition');
  const mobileIssGeometry = await phone.evaluate(() => {
    const box = (selector) => {
      const rect = document.querySelector(selector).getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, width: rect.width, height: rect.height };
    };
    return {
      panel: box('.iss-expedition'),
      narrative: box('.earth-copy'),
      primary: box('.earth-copy .primary-button'),
      credit: box('.earth-credit'),
      controls: [...document.querySelectorAll('.iss-time-actions button, .iss-heading .icon-button')].map((element) => {
        const rect = element.getBoundingClientRect();
        return { label: element.getAttribute('aria-label'), top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, width: rect.width, height: rect.height };
      }),
      viewportWidth: innerWidth,
      viewportHeight: innerHeight,
    };
  });
  check('mobile ISS panel and controls stay bounded and clear the Earth narrative, departure action, and credit', mobileIssGeometry.panel.top >= Math.max(mobileIssGeometry.narrative.bottom, mobileIssGeometry.primary.bottom) && mobileIssGeometry.panel.bottom <= mobileIssGeometry.credit.top && mobileIssGeometry.panel.left >= 0 && mobileIssGeometry.panel.right <= mobileIssGeometry.viewportWidth && mobileIssGeometry.panel.bottom <= mobileIssGeometry.viewportHeight && mobileIssGeometry.controls.every((control) => control.top >= mobileIssGeometry.panel.top && control.bottom <= mobileIssGeometry.panel.bottom && control.left >= 0 && control.right <= mobileIssGeometry.viewportWidth && control.width >= 44 && control.height >= 44), mobileIssGeometry);
  check('mobile ISS manual step preserves the exact selected instant', await phone.locator('.iss-selected-time time').getAttribute('datetime') === '2026-11-27T09:39:25.185Z' && phone.url().includes('iss=2026-11-27T09%3A39%3A25.185Z'));
  await shot(phone, 'mobile-earth-iss');
  await phone.getByRole('button', { name: 'Close ISS expedition' }).click();
  check('mobile ISS closes cleanly before leaving Earth', await phone.locator('.iss-expedition').count() === 0 && !phone.url().includes('iss='));
  await phone.getByRole('button', { name: 'Meet the Moon' }).click();
  await phone.waitForFunction((epoch) => document.querySelector('.scene-canvas')?.dataset.moonEpoch === epoch, moon.selection.defaultEpoch);
  await phone.getByRole('button', { name: 'Next 3 hours' }).click();
  await phone.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.moonEpoch === '2026-12-18T03:00:00.000Z');
  await noOverflow(phone, 'mobile Moon expedition');
  const mobileMoonGeometry = await phone.evaluate(() => {
    const box = (selector) => {
      const rect = document.querySelector(selector).getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, width: rect.width, height: rect.height };
    };
    return {
      panel: box('.moon-expedition'),
      narrative: box('.earth-copy'),
      primary: box('.earth-copy .primary-button'),
      credit: box('.earth-credit'),
      controls: [...document.querySelectorAll('.moon-expedition .iss-time-actions button, .moon-expedition .iss-heading .icon-button')].map((element) => {
        const rect = element.getBoundingClientRect();
        return { label: element.getAttribute('aria-label'), top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, width: rect.width, height: rect.height };
      }),
      viewportWidth: innerWidth,
      viewportHeight: innerHeight,
    };
  });
  check('mobile Moon panel and controls stay bounded and clear the Earth narrative, departure action, and credit', mobileMoonGeometry.panel.top >= Math.max(mobileMoonGeometry.narrative.bottom, mobileMoonGeometry.primary.bottom) && mobileMoonGeometry.panel.bottom <= mobileMoonGeometry.credit.top && mobileMoonGeometry.panel.left >= 0 && mobileMoonGeometry.panel.right <= mobileMoonGeometry.viewportWidth && mobileMoonGeometry.panel.bottom <= mobileMoonGeometry.viewportHeight && mobileMoonGeometry.controls.every((control) => control.top >= mobileMoonGeometry.panel.top && control.bottom <= mobileMoonGeometry.panel.bottom && control.left >= 0 && control.right <= mobileMoonGeometry.viewportWidth && control.width >= 44 && control.height >= 44), mobileMoonGeometry);
  check('mobile Moon manual step preserves the exact selected instant', await phone.locator('.moon-expedition .iss-selected-time time').getAttribute('datetime') === '2026-12-18T03:00:00.000Z' && phone.url().includes('moon=2026-12-18T03%3A00%3A00.000Z'));
  await shot(phone, 'mobile-earth-moon');
  await phone.getByRole('button', { name: 'Close Moon expedition' }).click();
  check('mobile Moon closes cleanly before leaving Earth', await phone.locator('.moon-expedition').count() === 0 && !phone.url().includes('moon='));
  await phone.getByRole('button', { name: 'Leave Earth' }).click();
  await ready(phone, 'solar');
  const mobileSolarFraming = await framingSnapshot(phone);
  const mobileSolarOrbit = projectedOrbit(mobileSolarFraming, mobileSolarFraming.fitRadius - 1.2);
  check('mobile Solar Fit contains the complete outer display orbit in its safe stage', insideFrame(mobileSolarOrbit, mobileSolarFraming.frame) && mobileSolarFraming.centerHit === 'CANVAS', { ...mobileSolarFraming, orbit: mobileSolarOrbit });
  await noOverflow(phone, 'mobile Solar System');
  await phone.getByRole('button', { name: 'Next day', exact: true }).click();
  await phone.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.solarEpoch === '2026-11-27T00:00:00.000Z');
  const mobileSolarGeometry = await phone.evaluate(() => {
    const box = (selector) => {
      const rect = document.querySelector(selector).getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, height: rect.height };
    };
    return { panel: box('.solar-time'), course: box('.solar-copy .primary-button'), worlds: box('.solar-worlds'), next: box('.solar-time-actions button[aria-label="Next day"]'), viewportWidth: innerWidth, viewportHeight: innerHeight };
  });
  check('mobile Solar time controls stay viewport-bounded and clear the course and planet rail', mobileSolarGeometry.panel.top >= mobileSolarGeometry.course.bottom && mobileSolarGeometry.panel.bottom <= mobileSolarGeometry.worlds.top && mobileSolarGeometry.panel.left >= 0 && mobileSolarGeometry.panel.right <= mobileSolarGeometry.viewportWidth && mobileSolarGeometry.panel.bottom <= mobileSolarGeometry.viewportHeight, mobileSolarGeometry);
  check('mobile epoch step preserves a 44px touch target and exact selected time', mobileSolarGeometry.next.height >= 44 && await phone.locator('.solar-time time').getAttribute('datetime') === '2026-11-27T00:00:00.000Z');
  await shot(phone, 'mobile-solar');
  const mobileSolarHoverTarget = await projectedNamedPoint(phone, 'solarBodyPositions', 'Earth');
  const cancelledSolarTouch = await mobile.newCDPSession(phone);
  await cancelledSolarTouch.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: mobileSolarHoverTarget.x, y: mobileSolarHoverTarget.y, id: 1 }],
  });
  await cancelledSolarTouch.send('Input.dispatchTouchEvent', {
    type: 'touchCancel',
    touchPoints: [],
  });
  await cancelledSolarTouch.detach();
  await phone.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.hoverSuppressed === 'true' && document.querySelector('.scene-object-tooltip')?.hidden);
  check('touch cancellation clears inspection without activating or replacing the scene', await phone.evaluate(() => window.__OTHER_WORLDS__?.view === 'solar' && window.__mobileFramingCanvas === document.querySelector('.scene-canvas canvas') && !document.querySelector('.scene-canvas')?.dataset.hoverKey));
  await hoverTarget(phone, mobileSolarHoverTarget, 'solar:Earth', 'Narrow-viewport Solar Earth');
  await shot(phone, 'mobile-solar-hover');
  await phone.mouse.move(0, 0);
  await phone.waitForFunction(() => document.querySelector('.scene-object-tooltip')?.hidden);
  const beforeMobileApproach = await framingSnapshot(phone);
  const mobileApproachTouch = await mobile.newCDPSession(phone);
  await mobileApproachTouch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: mobileSolarHoverTarget.x, y: mobileSolarHoverTarget.y, id: 1 }] });
  await mobileApproachTouch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await mobileApproachTouch.detach();
  await phone.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.solarApproachBody === 'Earth');
  await ready(phone, 'solar');
  const mobileApproached = await framingSnapshot(phone);
  const mobileApproachedEarth = await phone.locator('.scene-canvas').evaluate((element) => JSON.parse(element.dataset.solarBodyPositions).Earth);
  check('real mobile touch approaches Earth on the same canvas and follows its display target', mobileApproachedEarth.every((value, index) => Math.abs(mobileApproached.target[index] - value) < 0.000001) && Number(await phone.locator('.scene-canvas').getAttribute('data-display-range-ratio')) < Number(await phone.locator('.scene-canvas').getAttribute('data-fit-distance')) / beforeMobileApproach.fitDistance && await phone.evaluate(() => window.__mobileFramingCanvas === document.querySelector('.scene-canvas canvas')), { before: beforeMobileApproach, after: mobileApproached, earth: mobileApproachedEarth });
  await wayfindingLayout(phone, 'mobile Solar Earth close study', 'onscreen');
  const mobileReturnGeometry = await phone.evaluate(() => {
    const box = (selector) => {
      const rect = document.querySelector(selector).getBoundingClientRect();
      return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height };
    };
    const overlaps = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
    const button = box('.scene-return');
    return { button, narrative: box('.solar-copy'), time: box('.solar-time'), rail: box('.solar-worlds'), fit: box('.scene-fit'), overlaps: ['.solar-copy', '.solar-time', '.solar-worlds', '.scene-fit'].filter((selector) => overlaps(button, box(selector))) };
  });
  check('mobile return keeps a 44px target clear of narrative, time, planet rail, and Fit', mobileReturnGeometry.button.width >= 44 && mobileReturnGeometry.button.height >= 44 && mobileReturnGeometry.button.left >= 0 && mobileReturnGeometry.button.right <= 375 && mobileReturnGeometry.overlaps.length === 0, mobileReturnGeometry);
  await noOverflow(phone, 'mobile Solar close study');
  await shot(phone, 'mobile-solar-approach');
  await phone.getByRole('button', { name: /Return to whole Solar System/ }).tap();
  await phone.waitForFunction(() => !document.querySelector('.scene-canvas')?.dataset.solarApproachBody);
  await ready(phone, 'solar');
  const mobileReturned = await framingSnapshot(phone);
  check('mobile touch return restores the complete pre-approach pose and projection', sameCameraPose(beforeMobileApproach, mobileReturned, 0.00005) && await phone.evaluate(() => window.__mobileFramingCanvas === document.querySelector('.scene-canvas canvas')), { before: beforeMobileApproach, after: mobileReturned });
  await shot(phone, 'mobile-solar-returned');
  // Gate D: a deliberate closing pinch crosses the Solar boundary outward; a spreading pinch returns home.
  const mobileOutward = await pinchTowardBoundary(mobile, phone, {
    startSpan: 250,
    endSpan: 70,
    untilView: 'neighbourhood',
    onGathering: async () => { await shot(phone, 'mobile-solar-boundary-cue'); },
  });
  check('mobile closing pinch past the Solar boundary gathers the cue and travels to the nearby suns', mobileOutward.sawGathering && mobileOutward.arrived, mobileOutward);
  await ready(phone, 'neighbourhood');
  const mobileNarrativeAccess = await phone.evaluate(() => {
    const contacts = [innerWidth / 6, innerWidth / 2, (innerWidth * 5) / 6];
    const isCanvas = (x, y) => document.elementFromPoint(x, y)?.tagName === 'CANVAS';
    const fullCanvasRows = [];
    for (let y = 88; y <= 776; y += 8) {
      if (contacts.every((x) => isCanvas(x, y))) fullCanvasRows.push(y);
    }
    const narrative = document.querySelector('.neighbourhood-copy');
    return {
      narrativeHeight: narrative.getBoundingClientRect().height,
      narrativePointerEvents: getComputedStyle(narrative).pointerEvents,
      fullCanvasRows: fullCanvasRows.length,
      centreContacts: contacts.map((x) => document.elementFromPoint(x, 406)?.tagName ?? null),
    };
  });
  check('mobile neighbourhood leaves the centre and at least 40 full three-contact rows open to direct canvas manipulation', mobileNarrativeAccess.narrativeHeight < 350 && mobileNarrativeAccess.narrativePointerEvents === 'none' && mobileNarrativeAccess.fullCanvasRows >= 40 && mobileNarrativeAccess.centreContacts.every((hit) => hit === 'CANVAS'), mobileNarrativeAccess);
  await phone.evaluate(() => { window.__mobileNarrativeCanvas = document.querySelector('.scene-canvas canvas'); });
  const mobileNarrativeTouch = await mobile.newCDPSession(phone);
  try {
    await mobileNarrativeTouch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 187.5, y: 406, id: 1 }] });
    await mobileNarrativeTouch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 225, y: 438, id: 1 }] });
    await phone.waitForFunction(() => document.querySelector('.app')?.dataset.sceneManipulation === 'active');
    const mobileManipulating = await phone.evaluate(() => {
      const style = (selector) => getComputedStyle(document.querySelector(selector));
      return {
        rootState: document.querySelector('.app')?.dataset.sceneManipulation,
        sceneState: document.querySelector('.scene-canvas')?.dataset.manipulation,
        view: document.querySelector('.app')?.dataset.view,
        sameCanvas: window.__mobileNarrativeCanvas === document.querySelector('.scene-canvas canvas'),
        centreHit: document.elementFromPoint(187.5, 406)?.tagName ?? null,
        paragraphVisibility: style('.neighbourhood-copy > p').visibility,
        actionsVisibility: style('.neighbourhood-copy .expedition-actions').visibility,
        timeVisibility: style('.gaia-time').visibility,
      };
    });
    check('mobile one-finger neighbourhood drag recedes context while retaining the same place and canvas', mobileManipulating.rootState === 'active' && mobileManipulating.sceneState === 'active' && mobileManipulating.view === 'neighbourhood' && mobileManipulating.sameCanvas && mobileManipulating.centreHit === 'CANVAS' && mobileManipulating.paragraphVisibility === 'hidden' && mobileManipulating.actionsVisibility === 'hidden' && mobileManipulating.timeVisibility === 'hidden', mobileManipulating);
    await shot(phone, 'mobile-neighbourhood-manipulating');
  } finally {
    await mobileNarrativeTouch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await mobileNarrativeTouch.detach();
  }
  await phone.waitForFunction(() => document.querySelector('.app')?.dataset.sceneManipulation === 'rest', null, { timeout: 15_000 });
  check('mobile neighbourhood restores its narrative, actions, and time instrument at rest without changing place', await phone.locator('.neighbourhood-copy > p').isVisible() && await phone.locator('.neighbourhood-copy .expedition-actions').isVisible() && await phone.locator('.gaia-time').isVisible() && await phone.evaluate(() => window.__OTHER_WORLDS__?.view === 'neighbourhood' && window.__mobileNarrativeCanvas === document.querySelector('.scene-canvas canvas') && document.querySelector('.scene-canvas')?.dataset.manipulation === 'rest'));
  const mobileInward = await pinchTowardBoundary(mobile, phone, { startSpan: 70, endSpan: 250, untilView: 'solar' });
  check('mobile spreading pinch starts in the central canvas and crosses the neighbourhood boundary back to the Solar System', mobileInward.sawGathering && mobileInward.arrived && Math.abs(mobileInward.row - 406) < 0.001, mobileInward);
  await ready(phone, 'solar');
  await phone.getByRole('button', { name: 'Travel to nearby suns' }).click();
  await ready(phone, 'neighbourhood');
  await noOverflow(phone, 'mobile Gaia neighbourhood');
  check('mobile Gaia neighbourhood keeps journey, catalogue, and selected-time controls visible', await phone.getByRole('button', { name: 'Plot course for TRAPPIST-1' }).isVisible() && await phone.getByText('Catalogue & distance method', { exact: true }).isVisible() && await phone.locator('.gaia-time').isVisible());
  check('mobile spatial culling conserves all 384 exact sources and keeps both detail tiers', await phone.evaluate(() => {
    const data = document.querySelector('.scene-canvas')?.dataset;
    const ids = data?.gaiaDrawnSourceIds?.split(',').filter(Boolean) ?? [];
    const drawn = Number(data?.gaiaVisibleCount);
    return Number(data?.gaiaCatalogueCount) === 384 && drawn + Number(data?.gaiaCulledCount) === 384 && drawn < 384 && Number(data?.gaiaFullDetailCount) > 0 && Number(data?.gaiaReducedDetailCount) > 0 && Number(data?.gaiaFullDetailCount) + Number(data?.gaiaReducedDetailCount) === drawn && ids.length === drawn && new Set(ids).size === drawn;
  }));
  const mobileGaiaTimeGeometry = await phone.evaluate(() => {
    const box = (selector) => {
      const rect = document.querySelector(selector).getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, width: rect.width, height: rect.height };
    };
    return {
      panel: box('.gaia-time'),
      course: box('.neighbourhood-copy .primary-button'),
      disclosure: box('.view-neighbourhood .expedition-disclosure'),
      controls: [...document.querySelectorAll('.gaia-time-actions button, .gaia-time-slider input')].map((element) => box(`.gaia-time ${element.tagName === 'INPUT' ? 'input' : `button[aria-label="${element.getAttribute('aria-label')}"]`}`)),
      viewportWidth: innerWidth,
      viewportHeight: innerHeight,
    };
  });
  check('mobile Gaia time instrument clears journey and disclosure with 44px touch targets', mobileGaiaTimeGeometry.panel.top >= mobileGaiaTimeGeometry.course.bottom && mobileGaiaTimeGeometry.panel.bottom <= mobileGaiaTimeGeometry.disclosure.top && mobileGaiaTimeGeometry.panel.left >= 0 && mobileGaiaTimeGeometry.panel.right <= mobileGaiaTimeGeometry.viewportWidth && mobileGaiaTimeGeometry.controls.every((control) => control.width >= 44 && control.height >= 44 && control.top >= mobileGaiaTimeGeometry.panel.top && control.bottom <= mobileGaiaTimeGeometry.panel.bottom), mobileGaiaTimeGeometry);
  await shot(phone, 'mobile-neighbourhood');
  const mobileGaiaSnapshot = await framingSnapshot(phone);
  const mobileGaiaCandidates = gaia.stars.map((star) => {
    const ra = star.ra * Math.PI / 180;
    const dec = star.dec * Math.PI / 180;
    const radius = 5 + Math.log10(star.r_med_geo + 1) * 13;
    return { sourceId: star.source_id, ...projectedWorldPoint(mobileGaiaSnapshot, [radius * Math.cos(dec) * Math.cos(ra), radius * Math.sin(dec), radius * Math.cos(dec) * Math.sin(ra)]) };
  }).filter((point) => point.z > -1 && point.z < 1);
  const mobileGaiaCandidatesOnCanvas = await phone.evaluate((candidates) => candidates.filter((point) => document.elementFromPoint(point.x, point.y)?.tagName === 'CANVAS'), mobileGaiaCandidates);
  // Bare-canvas hit testing does not exclude the intentional NASA-host pick
  // radius. Ask the real hover picking path for a reachable Gaia source, then
  // replace hover with a genuine touch so activation—not fixture geometry—is tested.
  let mobileGaiaTarget = null;
  for (const candidate of mobileGaiaCandidatesOnCanvas) {
    await phone.mouse.move(candidate.x, candidate.y);
    await phone.waitForTimeout(120);
    const hoverKey = await phone.locator('.scene-canvas').getAttribute('data-hover-key');
    if (hoverKey === `gaia:${candidate.sourceId}`) { mobileGaiaTarget = candidate; break; }
  }
  if (!mobileGaiaTarget) throw new Error('No reachable mobile Gaia point could be projected for touch picking.');
  const gaiaTouch = await mobile.newCDPSession(phone);
  await gaiaTouch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: mobileGaiaTarget.x, y: mobileGaiaTarget.y, id: 1 }] });
  await gaiaTouch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await gaiaTouch.detach();
  await phone.locator('.gaia-inspector').waitFor();
  check('mobile touch activates the exact Gaia source without leaving persistent hover', await phone.locator('.gaia-inspector').getByText(`Gaia DR3 ${mobileGaiaTarget.sourceId}`, { exact: true }).isVisible() && await phone.locator('.scene-object-tooltip').evaluate((element) => element.hidden) && await phone.locator('.scene-canvas').evaluate((element) => !element.dataset.hoverKey), mobileGaiaTarget);
  await phone.getByRole('button', { name: 'Close Gaia source inspector' }).click();
  await phone.getByRole('button', { name: 'Next 1,000 years' }).click();
  await phone.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.gaiaYearOffset === '1000');
  check('mobile Gaia step preserves exact state and independently derived Barnard geometry', phone.url().includes('gaiaTime=1000') && await phone.locator('.gaia-time output').textContent() === 'J2016.0 + 1,000 Julian years · TCB' && await phone.evaluate((expected) => Math.abs(Number(document.querySelector('.scene-canvas')?.dataset.gaiaBarnardRaDeg) - expected.ra) < 1e-10 && Math.abs(Number(document.querySelector('.scene-canvas')?.dataset.gaiaBarnardDecDeg) - expected.dec) < 1e-10, barnardAt1000));
  await shot(phone, 'mobile-gaia-selected-time');
  await phone.getByText('Catalogue & distance method', { exact: true }).click();
  await phone.waitForFunction(() => getComputedStyle(document.querySelector('.gaia-time')).display === 'none');
  const mobileGaiaMethodGeometry = await phone.evaluate(() => {
    const panel = document.querySelector('.gaia-method > div').getBoundingClientRect();
    const course = document.querySelector('.neighbourhood-copy .primary-button').getBoundingClientRect();
    return { panelTop: panel.top, panelBottom: panel.bottom, panelLeft: panel.left, panelRight: panel.right, courseBottom: course.bottom, timeDisplay: getComputedStyle(document.querySelector('.gaia-time')).display, viewportWidth: innerWidth, viewportHeight: innerHeight };
  });
  check('mobile Gaia method clears the course, stays bounded, and suppresses the time instrument', mobileGaiaMethodGeometry.panelTop >= mobileGaiaMethodGeometry.courseBottom && mobileGaiaMethodGeometry.panelBottom <= mobileGaiaMethodGeometry.viewportHeight && mobileGaiaMethodGeometry.panelLeft >= 0 && mobileGaiaMethodGeometry.panelRight <= mobileGaiaMethodGeometry.viewportWidth && mobileGaiaMethodGeometry.timeDisplay === 'none', mobileGaiaMethodGeometry);
  await phone.waitForFunction(() => {
    const survey = document.querySelector('.gaia-survey-map img');
    const galaxy = document.querySelector('.milky-way-artwork img');
    return survey?.complete && survey.naturalWidth === 1500 && survey.naturalHeight === 750 && galaxy?.complete && galaxy.naturalWidth === 1000 && galaxy.naturalHeight === 1000;
  });
  const mobileSurveyGeometry = await phone.evaluate(() => {
    const map = document.querySelector('.gaia-survey-map').getBoundingClientRect();
    const galaxy = document.querySelector('.milky-way-artwork').getBoundingClientRect();
    const panel = document.querySelector('.gaia-method > div').getBoundingClientRect();
    const galaxyImage = document.querySelector('.milky-way-artwork img');
    return { mapLeft: map.left, mapRight: map.right, panelLeft: panel.left, panelRight: panel.right, pointCount: document.querySelectorAll('.gaia-survey-selection-point').length, galaxyLeft: galaxy.left, galaxyRight: galaxy.right, galaxyWidth: galaxy.width, galaxyLoaded: galaxyImage.complete && galaxyImage.naturalWidth === 1000 && galaxyImage.naturalHeight === 1000, galaxyStatus: document.querySelector('.milky-way-context').dataset.status, creditTargets: [...document.querySelectorAll('.milky-way-credit a')].map((link) => link.getBoundingClientRect().height) };
  });
  check('mobile Gaia survey image and all 384 fixed points fit within the horizontally bounded method sheet', mobileSurveyGeometry.mapLeft >= mobileSurveyGeometry.panelLeft && mobileSurveyGeometry.mapRight <= mobileSurveyGeometry.panelRight && mobileSurveyGeometry.pointCount === 384, mobileSurveyGeometry);
  check('mobile Milky Way artwork is complete, bounded, explicitly imagined, and has 44px credit links', mobileSurveyGeometry.galaxyLoaded && mobileSurveyGeometry.galaxyStatus === 'IMAGINED' && mobileSurveyGeometry.galaxyLeft >= mobileSurveyGeometry.panelLeft && mobileSurveyGeometry.galaxyRight <= mobileSurveyGeometry.panelRight && mobileSurveyGeometry.galaxyWidth > 200 && mobileSurveyGeometry.creditTargets.length === 2 && mobileSurveyGeometry.creditTargets.every((height) => height >= 44), mobileSurveyGeometry);
  await phone.locator('.milky-way-context').scrollIntoViewIfNeeded();
  await shot(phone, 'mobile-milky-way-context');
  await phone.locator('.gaia-survey-context').scrollIntoViewIfNeeded();
  await shot(phone, 'mobile-gaia-method');
  await phone.getByRole('button', { name: 'Close catalogue and distance method' }).click();
  await phone.waitForFunction(() => getComputedStyle(document.querySelector('.gaia-time')).display !== 'none');
  check('mobile Gaia method dismissal restores the time instrument', !await phone.locator('.gaia-method').evaluate((element) => element.open) && await phone.locator('.gaia-time').isVisible());
  await phone.getByText('Catalogue & distance method', { exact: true }).click();
  await phone.getByLabel('Inspect by Gaia source ID').selectOption(BARNARD_SOURCE_ID);
  await phone.waitForFunction(() => getComputedStyle(document.querySelector('.gaia-time')).display === 'none');
  check('mobile source selection opens a bounded inspector and suppresses the time instrument and covered secondary action', await phone.locator('.gaia-inspector').isVisible() && !await phone.locator('.gaia-time').isVisible() && !await phone.getByRole('button', { name: 'Open the full exoplanet atlas' }).isVisible() && await phone.locator('.gaia-inspector').evaluate((element) => { const box = element.getBoundingClientRect(); return box.top >= 0 && box.bottom <= window.innerHeight && box.left >= 0 && box.right <= window.innerWidth && element.scrollHeight >= element.clientHeight; }));
  const mobileGaiaGeometry = await phone.evaluate(() => {
    const inspector = document.querySelector('.gaia-inspector').getBoundingClientRect();
    const course = document.querySelector('.neighbourhood-copy .primary-button').getBoundingClientRect();
    return { inspectorTop: inspector.top, courseBottom: course.bottom };
  });
  check('mobile Gaia inspector does not cover the primary course action', mobileGaiaGeometry.inspectorTop >= mobileGaiaGeometry.courseBottom, mobileGaiaGeometry);
  await shot(phone, 'mobile-gaia-source');
  await phone.getByRole('button', { name: 'Close Gaia source inspector' }).click();
  check('closing mobile Gaia inspection restores the secondary action and time instrument', await phone.getByRole('button', { name: 'Open the full exoplanet atlas' }).isVisible() && await phone.locator('.gaia-time').isVisible());
  await phone.evaluate(() => { window.__gaiaValidationCanvas = document.querySelector('.scene-canvas canvas'); });
  const mobileObserverBefore = await phone.evaluate(() => ({ camera: { ...window.__OTHER_WORLDS__.camera }, nasa: document.querySelector('.scene-canvas')?.dataset.nasaHostPositions }));
  await phone.getByRole('button', { name: 'Observe from Barnard’s Star' }).click();
  await phone.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.gaiaObserver === 'barnard');
  await ready(phone, 'neighbourhood');
  check('mobile observer shift preserves selected time, canvas, camera, and independent source geometry', phone.url().includes('gaiaTime=1000&gaiaObserver=barnard') && await phone.locator('.gaia-time output').textContent() === 'J2016.0 + 1,000 Julian years · TCB' && await phone.evaluate(({ before, expected }) => {
    const data = document.querySelector('.scene-canvas')?.dataset;
    const camera = window.__OTHER_WORLDS__.camera;
    return window.__gaiaValidationCanvas === document.querySelector('.scene-canvas canvas') && Object.keys(before.camera).every((key) => Math.abs(camera[key] - before.camera[key]) < 0.000001) && data?.gaiaCatalogueCount === '383' && data?.nasaHostPositions === undefined && Math.abs(Number(data?.gaiaPatternRaDeg) - expected.ra) < 1e-10 && Math.abs(Number(data?.gaiaPatternDecDeg) - expected.dec) < 1e-10;
  }, { before: mobileObserverBefore, expected: patternBarnardAt1000[0] }));
  await noOverflow(phone, 'mobile Barnard observer');
  const mobileObserverGeometry = await phone.evaluate(() => {
    const box = (selector) => {
      const rect = document.querySelector(selector).getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, width: rect.width, height: rect.height };
    };
    return {
      panel: box('.gaia-time'),
      course: box('.neighbourhood-copy .primary-button'),
      method: box('.gaia-method'),
      disclosure: box('.view-neighbourhood .expedition-disclosure'),
      controls: [...document.querySelectorAll('.gaia-time-actions button, .gaia-time-slider input')].map((element) => box(`.gaia-time ${element.tagName === 'INPUT' ? 'input' : `button[aria-label="${element.getAttribute('aria-label')}"]`}`)),
      viewportWidth: innerWidth,
      viewportHeight: innerHeight,
    };
  });
  check('mobile shifted instrument clears course, method, and disclosure with 44px touch targets', mobileObserverGeometry.course.bottom <= mobileObserverGeometry.method.top && mobileObserverGeometry.panel.top >= mobileObserverGeometry.method.bottom && mobileObserverGeometry.panel.bottom <= mobileObserverGeometry.disclosure.top && mobileObserverGeometry.panel.left >= 0 && mobileObserverGeometry.panel.right <= mobileObserverGeometry.viewportWidth && mobileObserverGeometry.panel.bottom <= mobileObserverGeometry.viewportHeight && mobileObserverGeometry.controls.every((control) => control.width >= 44 && control.height >= 44 && control.top >= mobileObserverGeometry.panel.top && control.bottom <= mobileObserverGeometry.panel.bottom), mobileObserverGeometry);
  check('mobile shifted narrative discloses the illustrative thread and hidden NASA hosts', await phone.getByText(/Six real stars: an illustrative thread/).isVisible() && await phone.locator('.neighbourhood-copy > p', { hasText: /NASA hosts are hidden/ }).isVisible());
  await shot(phone, 'mobile-gaia-barnard');
  await phone.getByRole('button', { name: 'Return to the Sun observer' }).click();
  await phone.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.gaiaObserver === 'sun');
  check('mobile return restores the source count, original NASA overlay, URL, canvas, and camera', !phone.url().includes('gaiaObserver=') && phone.url().includes('gaiaTime=1000') && await phone.evaluate((before) => {
    const data = document.querySelector('.scene-canvas')?.dataset;
    const camera = window.__OTHER_WORLDS__.camera;
    return data?.gaiaCatalogueCount === '384' && data?.nasaHostPositions === before.nasa && window.__gaiaValidationCanvas === document.querySelector('.scene-canvas canvas') && Object.keys(before.camera).every((key) => Math.abs(camera[key] - before.camera[key]) < 0.000001);
  }, mobileObserverBefore));
  await phone.getByRole('button', { name: 'Show the Galactic frame guides' }).click();
  await phone.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.galacticFrame === 'on');
  check('mobile Galactic frame toggle is exact-linked and matches the independent reference', phone.url().includes('gaiaTime=1000&galacticFrame=1') && await phone.evaluate((centre) => Math.abs(Number(document.querySelector('.scene-canvas')?.dataset.galacticCentreRaDeg) - centre.ra) < 0.000005 && document.querySelector('.scene-canvas')?.dataset.galacticPlaneCircle?.split('|').length === 128, galacticCentreReference));
  await noOverflow(phone, 'mobile Galactic frame neighbourhood');
  await shot(phone, 'mobile-neighbourhood-galactic');
  await phone.getByRole('button', { name: 'Hide the Galactic frame guides' }).click();
  await phone.waitForFunction(() => !document.querySelector('.scene-canvas')?.dataset.galacticFrame);
  await phone.goto(base, { waitUntil: 'networkidle' });
  await ready(phone, 'earth');
  await phone.getByRole('button', { name: 'Explore the exoplanet atlas' }).click();
  await ready(phone, 'atlas');
  await noOverflow(phone, 'mobile atlas');
  await shot(phone, 'mobile-atlas');
  await exerciseDiscoveryMap(phone, 'mobile Atlas', { capturePrefix: 'mobile-discovery' });
  await exerciseConstellationsStory(phone, 'mobile', { mobile: true, capturePrefix: 'mobile-story' });
  await exerciseMovingSkyStory(phone, 'mobile', { mobile: true, capturePrefix: 'mobile-moving-sky' });
  await exerciseLookingBackStory(phone, 'mobile', { mobile: true, capturePrefix: 'mobile-looking-back' });
  await exerciseYouAreHereStory(phone, 'mobile', { mobile: true, capturePrefix: 'mobile-you-are-here' });
  await exerciseWorldStory(phone, 'mobile', { mobile: true, capturePrefix: 'mobile-world-story' });
  await phone.getByLabel('Search planets or host stars').fill('K2-18 b');
  await phone.locator('.search-results button').filter({ hasText: 'K2-18 b' }).first().click();
  await ready(phone, 'system');
  await noOverflow(phone, 'mobile system');
  await phone.getByRole('button', { name: 'Approach K2-18 b' }).click();
  await ready(phone, 'planet');
  await noOverflow(phone, 'mobile planet');
  check('mobile uses a non-terrain atmospheric treatment for K2-18 b', await phone.getByText(/Illustrative atmosphere · seed/).isVisible());
  check('Earth comparison remains scoped to TRAPPIST-1 e rather than leaking into another world', await phone.getByRole('button', { name: 'Compare with Earth' }).count() === 0);
  await shot(phone, 'mobile-planet');
  const backPosition = await phone.getByRole('button', { name: 'Back to the system' }).evaluate((element) => ({ top: element.getBoundingClientRect().top, position: getComputedStyle(element).position }));
  check('mobile back navigation stays above the portrait metadata', backPosition.position === 'fixed' && backPosition.top >= 70 && backPosition.top < 150, backPosition);
  const touchTarget = await phone.getByRole('button', { name: 'Inspect the evidence' }).evaluate((element) => ({ width: element.getBoundingClientRect().width, height: element.getBoundingClientRect().height }));
  check('primary mobile action meets 44px touch target', touchTarget.height >= 44 && touchTarget.width >= 44, touchTarget);
  check('mobile preserves look-back and Share actions', await phone.getByRole('button', { name: 'Look back toward home' }).isVisible() && await phone.locator('.planet-actions').getByRole('button', { name: 'Share this world' }).isVisible());
  const mobileActionGeometry = await phone.evaluate(() => {
    const box = (selector) => {
      const rect = document.querySelector(selector).getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right };
    };
    return { guide: box('.wonder-panel'), secondary: box('.planet-secondary-actions'), primary: box('.planet-actions > .primary-button') };
  });
  check('mobile secondary actions do not overlap the field guide or primary action', mobileActionGeometry.secondary.top >= mobileActionGeometry.guide.bottom && mobileActionGeometry.primary.top >= mobileActionGeometry.secondary.bottom && mobileActionGeometry.secondary.left >= 0 && mobileActionGeometry.secondary.right <= 375, mobileActionGeometry);
  await phone.locator('.planet-actions').getByRole('button', { name: 'Share this world' }).click();
  await phone.locator('.share-preview[data-template="portrait"] img').waitFor({ timeout: 45_000 });
  await noOverflow(phone, 'mobile Share');
  const mobileDownload = phone.getByRole('button', { name: 'Download PNG' });
  check('mobile Share keeps templates and export tappable without sliders', await mobileDownload.isVisible() && await mobileDownload.evaluate((element) => element.getBoundingClientRect().height >= 44) && await phone.locator('.share-template-picker > button').count() === 3 && await phone.getByRole('slider').count() === 0);
  await shot(phone, 'mobile-share');
  await phone.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('Clipboard blocked for validation')) } }));
  await phone.locator('.share-actions').getByRole('button', { name: 'Copy exact link' }).click();
  check('blocked clipboard selects the exact link for manual recovery', await phone.locator('#share-exact-link').evaluate((element) => document.activeElement === element && element.selectionStart === 0 && element.selectionEnd === element.value.length));
  await phone.locator('.share-header').getByRole('button', { name: 'Close Share' }).click();
  await phone.getByRole('button', { name: 'Inspect the evidence' }).click();
  await phone.getByRole('dialog').waitFor();
  await noOverflow(phone, 'mobile evidence');
  await shot(phone, 'mobile-evidence');
  await phone.keyboard.press('Escape');

  await phone.goto(`${base}/?planet=Kepler-16+b&view=system&from=atlas`, { waitUntil: 'networkidle' });
  await ready(phone, 'system');
  await noOverflow(phone, 'mobile circumbinary system');
  check('mobile circumbinary arrival retains source truth, disclosure, and a tappable approach', await phone.locator('.scene-canvas').evaluate((element) => element.dataset.systemArchitecture === 'circumbinary' && element.dataset.systemStarCount === '2' && element.dataset.systemCompanionGeometry === 'IMAGINED' && element.dataset.systemSelectedOrbitBasis === 'MEASURED' && element.dataset.systemSelectedOrbitAu === '0.7048') && await phone.getByText('Two stars. Kepler-16 b orbits the binary.', { exact: true }).isVisible() && await phone.getByRole('button', { name: 'Approach Kepler-16 b' }).evaluate((element) => element.getBoundingClientRect().height >= 44));
  const mobileSystemGeometry = await phone.evaluate(() => {
    const box = (selector) => {
      const rect = document.querySelector(selector).getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, width: rect.width, height: rect.height };
    };
    const scene = document.querySelector('.scene-canvas');
    return {
      facts: box('.world-facts'),
      rail: box('.sibling-rail'),
      approach: box('.system-actions .primary-button'),
      fingerprint: box('.system-fingerprint'),
      scale: Number(scene.dataset.systemDisplayScale),
      offsetY: Number(scene.dataset.systemDisplayOffsetY),
      host: scene.dataset.systemHostDisplay,
      companion: scene.dataset.systemCompanionDisplay,
    };
  });
  const mobileSystemFraming = await framingSnapshot(phone);
  const mobileOrbitRadius = 3.8 + Math.log1p(0.7048) * 5;
  const mobileOrbitBounds = projectedOrbit(mobileSystemFraming, mobileOrbitRadius);
  const mobileProjectionDetails = { ...mobileSystemGeometry, framing: mobileSystemFraming, orbit: mobileOrbitBounds };
  check('mobile camera fitting clears facts, planet selector, and fingerprint without transforming archive display geometry', mobileSystemGeometry.scale === 1 && mobileSystemGeometry.offsetY === 0 && mobileSystemGeometry.host === '-1.2,0,0' && mobileSystemGeometry.companion === '1.2,0,0' && insideFrame(mobileOrbitBounds, mobileSystemFraming.frame) && mobileSystemFraming.centerHit === 'CANVAS' && mobileOrbitBounds.top >= mobileSystemGeometry.facts.bottom + 12 && mobileOrbitBounds.bottom <= mobileSystemGeometry.rail.top - 12 && mobileSystemGeometry.fingerprint.left >= mobileOrbitBounds.right + 4, mobileProjectionDetails);
  check('mobile planet selector and approach action retain an intentional gap and 44px targets', mobileSystemGeometry.rail.bottom + 8 <= mobileSystemGeometry.approach.top && mobileSystemGeometry.rail.height >= 44 && mobileSystemGeometry.approach.height >= 44, mobileProjectionDetails);
  await shot(phone, 'mobile-system-circumbinary');
  performance.mobileCircumbinarySystem = await phone.evaluate(() => ({ ...window.__OTHER_WORLDS__ }));
  await mobile.close();

  for (const width of [768, 1024]) {
    const responsive = await browser.newContext({ viewport: { width, height: 900 } });
    const responsivePage = await responsive.newPage();
    watch(responsivePage, `responsive-${width}`);
    await responsivePage.goto(`${base}/?view=atlas`, { waitUntil: 'networkidle' });
    await ready(responsivePage, 'atlas');
    await noOverflow(responsivePage, `${width}px atlas`);
    check(`${width}px search remains usable`, await responsivePage.getByLabel('Search planets or host stars').isVisible());
    await exerciseDiscoveryMap(responsivePage, `${width}px Atlas`);
    await shot(responsivePage, `responsive-${width}-atlas`);
    await responsive.close();
  }

  const reduced = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
  const quiet = await reduced.newPage();
  watch(quiet, 'reduced-motion');
  await quiet.goto(base, { waitUntil: 'networkidle' });
  await ready(quiet, 'earth');
  await quiet.getByRole('button', { name: 'Meet the ISS' }).click();
  await quiet.waitForFunction((epoch) => document.querySelector('.scene-canvas')?.dataset.issEpoch === epoch, iss.selection.defaultEpoch);
  check('reduced-motion ISS has no playback control or CSS animation', await quiet.getByRole('button', { name: /Play/ }).count() === 0 && await quiet.locator('.iss-expedition').evaluate((element) => getComputedStyle(element).animationName === 'none'));
  await quiet.getByRole('button', { name: 'Next 10 minutes' }).click();
  await quiet.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.issEpoch === '2026-11-27T09:39:25.185Z');
  check('reduced-motion ISS retains explicit ten-minute stepping', await quiet.locator('.iss-selected-time time').getAttribute('datetime') === '2026-11-27T09:39:25.185Z');
  await shot(quiet, 'desktop-earth-iss-reduced-motion');
  await quiet.getByRole('button', { name: 'Close ISS expedition' }).click();
  await quiet.getByRole('button', { name: 'Meet the Moon' }).click();
  await quiet.waitForFunction((epoch) => document.querySelector('.scene-canvas')?.dataset.moonEpoch === epoch, moon.selection.defaultEpoch);
  check('reduced-motion Moon has no playback control or CSS animation', await quiet.getByRole('button', { name: /Play/ }).count() === 0 && await quiet.locator('.moon-expedition').evaluate((element) => getComputedStyle(element).animationName === 'none'));
  await quiet.getByRole('button', { name: 'Next 3 hours' }).click();
  await quiet.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.moonEpoch === '2026-12-18T03:00:00.000Z');
  check('reduced-motion Moon retains explicit three-hour stepping', await quiet.locator('.moon-expedition .iss-selected-time time').getAttribute('datetime') === '2026-12-18T03:00:00.000Z');
  await shot(quiet, 'desktop-earth-moon-reduced-motion');
  await quiet.getByRole('button', { name: 'Close Moon expedition' }).click();
  await quiet.getByRole('button', { name: 'Leave Earth' }).click();
  await ready(quiet, 'solar');
  check('reduced-motion disables the journey transition', await quiet.locator('.journey-wipe').evaluate((element) => getComputedStyle(element).display === 'none'));
  check('reduced-motion replaces automatic playback with an explicit explanation', await quiet.getByRole('button', { name: 'Play model time' }).count() === 0 && await quiet.getByText('Reduced motion · use explicit date steps.', { exact: true }).isVisible());
  await quiet.getByRole('button', { name: 'Fit Solar System' }).click();
  const quietFit = await framingSnapshot(quiet);
  check('reduced-motion Fit is immediate and retains the complete outer orbit', quietFit.transitioning === 'false' && Math.abs(Math.hypot(...quietFit.position) - quietFit.fitDistance) < 0.001 && insideFrame(projectedOrbit(quietFit, quietFit.fitRadius - 1.2), quietFit.frame), quietFit);
  await quiet.getByRole('button', { name: 'Next day', exact: true }).click();
  await quiet.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.solarEpoch === '2026-11-27T00:00:00.000Z');
  check('reduced-motion retains deterministic manual epoch stepping', await quiet.locator('.solar-time time').getAttribute('datetime') === '2026-11-27T00:00:00.000Z' && await quiet.locator('.solar-time').evaluate((element) => getComputedStyle(element).animationName === 'none'));
  await shot(quiet, 'desktop-solar-reduced-motion');
  const quietHoverTarget = await projectedNamedPoint(quiet, 'solarBodyPositions', 'Earth');
  await hoverTarget(quiet, quietHoverTarget, 'solar:Earth', 'Reduced-motion Solar Earth');
  await shot(quiet, 'desktop-solar-hover-reduced-motion');
  await quiet.evaluate(() => { window.__reducedManipulationCanvas = document.querySelector('.scene-canvas canvas'); });
  await quiet.mouse.down();
  await quiet.mouse.move(quietHoverTarget.x + 32, quietHoverTarget.y + 24, { steps: 8 });
  await quiet.waitForFunction(() => document.querySelector('.app')?.dataset.sceneManipulation === 'active');
  const quietManipulating = await quiet.evaluate(() => {
    const narrativeStyle = getComputedStyle(document.querySelector('.solar-copy'));
    return {
      rootState: document.querySelector('.app')?.dataset.sceneManipulation,
      sceneState: document.querySelector('.scene-canvas')?.dataset.manipulation,
      sameCanvas: window.__reducedManipulationCanvas === document.querySelector('.scene-canvas canvas'),
      paragraphVisibility: getComputedStyle(document.querySelector('.solar-copy > p')).visibility,
      timeVisibility: getComputedStyle(document.querySelector('.solar-time')).visibility,
      worldsVisibility: getComputedStyle(document.querySelector('.solar-worlds')).visibility,
      animationName: narrativeStyle.animationName,
      transitionDuration: narrativeStyle.transitionDuration,
    };
  });
  check('reduced-motion Solar drag recedes context without CSS animation or transition and preserves the canvas', quietManipulating.rootState === 'active' && quietManipulating.sceneState === 'active' && quietManipulating.sameCanvas && quietManipulating.paragraphVisibility === 'hidden' && quietManipulating.timeVisibility === 'hidden' && quietManipulating.worldsVisibility === 'hidden' && quietManipulating.animationName === 'none' && quietManipulating.transitionDuration === '0s', quietManipulating);
  await shot(quiet, 'desktop-solar-manipulating-reduced-motion');
  await quiet.mouse.up();
  await quiet.waitForFunction(() => document.querySelector('.app')?.dataset.sceneManipulation === 'rest', null, { timeout: 15_000 });
  check('reduced-motion Solar context and time controls restore immediately after input settles', await quiet.locator('.solar-copy > p').isVisible() && await quiet.locator('.solar-time').isVisible() && await quiet.locator('.solar-worlds').isVisible() && await quiet.evaluate(() => window.__reducedManipulationCanvas === document.querySelector('.scene-canvas canvas') && document.querySelector('.scene-canvas')?.dataset.manipulation === 'rest'));
  await quiet.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.hoverSuppressed === 'true' && document.querySelector('.scene-object-tooltip')?.hidden);
  check('actual drag suppresses and clears hover without accidental activation in reduced motion', await quiet.locator('.scene-canvas').evaluate((element) => !element.dataset.hoverKey && element.dataset.hoverSuppressed === 'true') && await quiet.locator('.scene-object-tooltip').evaluate((element) => element.hidden) && await quiet.evaluate(() => window.__OTHER_WORLDS__?.view === 'solar'));
  const quietBeforeApproach = await framingSnapshot(quiet);
  await quiet.evaluate(() => { window.__reducedApproachCanvas = document.querySelector('.scene-canvas canvas'); });
  await quiet.locator('.solar-worlds [data-solar-body="Earth"]').focus();
  await quiet.keyboard.press('Enter');
  await quiet.waitForFunction(() => {
    const data = document.querySelector('.scene-canvas')?.dataset;
    const earth = data?.solarBodyPositions ? JSON.parse(data.solarBodyPositions).Earth : [];
    const target = data?.cameraPose?.split(',').map(Number).slice(3, 6) ?? [];
    return data?.solarApproachBody === 'Earth' && data.cameraTransitioning === 'false' && earth.every((value, index) => Math.abs(target[index] - value) < 0.000001);
  });
  const quietApproach = await framingSnapshot(quiet);
  check('reduced-motion keyboard approach is immediate, preserves the canvas, and centres the selected-epoch Earth', quietApproach.transitioning === 'false' && await quiet.locator('.journey-wipe').evaluate((element) => getComputedStyle(element).display === 'none') && await quiet.locator('.scene-return').evaluate((element) => getComputedStyle(element).animationName === 'none') && await quiet.evaluate(() => window.__reducedApproachCanvas === document.querySelector('.scene-canvas canvas')), { before: quietBeforeApproach, after: quietApproach });
  await wayfindingLayout(quiet, 'reduced-motion Solar Earth close study', 'onscreen');
  await shot(quiet, 'desktop-solar-approach-reduced-motion');
  await quiet.getByRole('button', { name: /Return to whole Solar System/ }).click();
  // Approach removal and the transition flag are synchronous, but cameraPose is
  // a 100 ms diagnostic. Wait for the restored values rather than sampling the
  // approached pose after the return has already happened.
  await quiet.waitForFunction((expected) => {
    const data = document.querySelector('.scene-canvas')?.dataset;
    const pose = data?.cameraPose?.split(',').map(Number) ?? [];
    return !data?.solarApproachBody && data?.cameraTransitioning === 'false' && [...expected.position, ...expected.target].every((value, index) => Math.abs(pose[index] - value) <= 0.000001);
  }, { position: quietBeforeApproach.position, target: quietBeforeApproach.target });
  const quietReturned = await framingSnapshot(quiet);
  check('reduced-motion return is immediate and restores the exact pre-approach pose and projection', sameCameraPose(quietBeforeApproach, quietReturned, 0.000001) && quietReturned.transitioning === 'false' && await quiet.evaluate(() => window.__reducedApproachCanvas === document.querySelector('.scene-canvas canvas')), { before: quietBeforeApproach, after: quietReturned });
  await shot(quiet, 'desktop-solar-returned-reduced-motion');
  // Gate D: reduced-motion boundary travel stays immediate and keeps the same canvas.
  await quiet.evaluate(() => { window.__quietBoundaryCanvas = document.querySelector('.scene-canvas canvas'); });
  const quietOutward = await wheelTowardBoundary(quiet, 240, { untilView: 'neighbourhood' });
  check('reduced-motion outward boundary scroll reaches the nearby suns without a camera transition or canvas rebuild', quietOutward.sawGathering && quietOutward.arrived && await quiet.evaluate(() => window.__quietBoundaryCanvas === document.querySelector('.scene-canvas canvas')) && await quiet.locator('.scene-canvas').getAttribute('data-camera-transitioning') === 'false', quietOutward);
  await ready(quiet, 'neighbourhood');
  const quietInward = await wheelTowardBoundary(quiet, -240, { untilView: 'solar' });
  check('reduced-motion inward boundary scroll returns to the Solar System on the same canvas', quietInward.sawGathering && quietInward.arrived && await quiet.evaluate(() => window.__quietBoundaryCanvas === document.querySelector('.scene-canvas canvas')) && await quiet.locator('.scene-canvas').getAttribute('data-camera-transitioning') === 'false', quietInward);
  await ready(quiet, 'solar');
  await quiet.getByRole('button', { name: 'Travel to nearby suns' }).click();
  await ready(quiet, 'neighbourhood');
  await noOverflow(quiet, 'reduced-motion Gaia neighbourhood');
  check('reduced-motion retains the complete Gaia scene, source audit, and manual time controls', await quiet.locator('.gaia-method').isVisible() && await quiet.getByRole('button', { name: 'Plot course for TRAPPIST-1' }).isVisible() && await quiet.locator('.gaia-time').isVisible() && await quiet.getByRole('button', { name: /Play/ }).count() === 0);
  await quiet.getByRole('button', { name: 'Next 1,000 years' }).click();
  await quiet.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.gaiaYearOffset === '1000');
  check('reduced-motion Gaia retains explicit stepping without CSS animation', quiet.url().includes('gaiaTime=1000') && await quiet.locator('.gaia-time output').textContent() === 'J2016.0 + 1,000 Julian years · TCB' && await quiet.locator('.gaia-time').evaluate((element) => getComputedStyle(element).animationName === 'none'));
  await shot(quiet, 'desktop-neighbourhood-reduced-motion');
  await quiet.getByRole('button', { name: 'Show the Galactic frame guides' }).click();
  await quiet.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.galacticFrame === 'on');
  check('reduced-motion Galactic frame is explicit, exact-linked, CSS-animation-free, and reference-matched', quiet.url().includes('gaiaTime=1000&galacticFrame=1') && await quiet.locator('.gaia-time').evaluate((element) => getComputedStyle(element).animationName === 'none') && await quiet.evaluate((centre) => {
    const data = document.querySelector('.scene-canvas')?.dataset;
    return Math.abs(Number(data?.galacticCentreRaDeg) - centre.ra) < 0.000005 && Math.abs(Number(data?.galacticCentreDecDeg) - centre.dec) < 0.000005 && data?.galacticPlaneCircle?.split('|').length === 128;
  }, galacticCentreReference));
  await shot(quiet, 'desktop-neighbourhood-galactic-reduced-motion');
  await quiet.getByRole('button', { name: 'Hide the Galactic frame guides' }).click();
  await quiet.waitForFunction(() => !document.querySelector('.scene-canvas')?.dataset.galacticFrame);
  await quiet.getByRole('button', { name: 'Observe from Barnard’s Star' }).click();
  await quiet.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.gaiaObserver === 'barnard');
  check('reduced-motion observer shift is explicit, exact-linkable, and free of CSS animation', quiet.url().includes('gaiaTime=1000&gaiaObserver=barnard') && await quiet.locator('.gaia-time').evaluate((element) => getComputedStyle(element).animationName === 'none') && await quiet.evaluate((expected) => {
    const data = document.querySelector('.scene-canvas')?.dataset;
    return data?.gaiaCatalogueCount === '383' && Math.abs(Number(data?.gaiaPatternRaDeg) - expected.ra) < 1e-10 && Math.abs(Number(data?.gaiaPatternDecDeg) - expected.dec) < 1e-10;
  }, patternBarnardAt1000[0]));
  await noOverflow(quiet, 'reduced-motion Barnard observer');
  await shot(quiet, 'desktop-gaia-barnard-reduced-motion');
  await quiet.getByRole('button', { name: 'Next 1,000 years' }).click();
  await quiet.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.gaiaYearOffset === '2000');
  check('reduced-motion shifted manual time preserves the observer and updates derived geometry', quiet.url().includes('gaiaTime=2000&gaiaObserver=barnard') && await quiet.evaluate((expected) => Math.abs(Number(document.querySelector('.scene-canvas')?.dataset.gaiaPatternRaDeg) - expected.ra) < 1e-10 && Math.abs(Number(document.querySelector('.scene-canvas')?.dataset.gaiaPatternDecDeg) - expected.dec) < 1e-10, patternBarnardAt2000[0]));
  await quiet.getByRole('button', { name: 'Return to the Sun observer' }).click();
  await quiet.waitForFunction(() => document.querySelector('.scene-canvas')?.dataset.gaiaObserver === 'sun');
  await quiet.getByText('Catalogue & distance method', { exact: true }).click();
  await quiet.waitForFunction(() => {
    const survey = document.querySelector('.gaia-survey-map img');
    const galaxy = document.querySelector('.milky-way-artwork img');
    return survey?.complete && survey.naturalWidth === 1500 && survey.naturalHeight === 750 && galaxy?.complete && galaxy.naturalWidth === 1000 && galaxy.naturalHeight === 1000;
  });
  check('reduced-motion Gaia survey retains the fixed reference image and 384 points without CSS animation', await quiet.locator('.gaia-survey-selection-point').count() === 384 && await quiet.locator('.gaia-survey-context').evaluate((element) => getComputedStyle(element).animationName === 'none'));
  check('reduced-motion Milky Way artwork retains its complete honest figure without animation or transition', await quiet.locator('.milky-way-context').evaluate((figure) => {
    const image = figure.querySelector('img');
    return figure.dataset.status === 'IMAGINED' && figure.dataset.solarSystemLocation === 'SOURCE_ANNOTATED' && image?.complete && image.naturalWidth === 1000 && image.naturalHeight === 1000 && getComputedStyle(figure).animationName === 'none' && getComputedStyle(image).transitionDuration === '0s' && /educated guesses from incomplete data/.test(figure.textContent ?? '');
  }));
  await quiet.locator('.milky-way-context').scrollIntoViewIfNeeded();
  await shot(quiet, 'desktop-milky-way-context-reduced-motion');
  await quiet.locator('.gaia-survey-context').scrollIntoViewIfNeeded();
  await shot(quiet, 'desktop-gaia-method-reduced-motion');
  await quiet.getByRole('button', { name: 'Close catalogue and distance method' }).click();
  await quiet.goto(`${base}/?view=atlas`, { waitUntil: 'networkidle' });
  await ready(quiet, 'atlas');
  await exerciseDiscoveryMap(quiet, 'reduced-motion Atlas', { capturePrefix: 'desktop-discovery-reduced-motion' });
  await exerciseConstellationsStory(quiet, 'reduced-motion', { capturePrefix: 'desktop-story-reduced-motion' });
  await exerciseMovingSkyStory(quiet, 'reduced-motion', { capturePrefix: 'desktop-moving-sky-reduced-motion' });
  await exerciseLookingBackStory(quiet, 'reduced-motion', { capturePrefix: 'desktop-looking-back-reduced-motion' });
  await exerciseYouAreHereStory(quiet, 'reduced-motion', { capturePrefix: 'desktop-you-are-here-reduced-motion' });
  await exerciseWorldStory(quiet, 'reduced-motion', { capturePrefix: 'desktop-world-story-reduced-motion' });
  await quiet.goto(`${base}/?planet=Kepler-16+b&view=system&from=atlas`, { waitUntil: 'networkidle' });
  await ready(quiet, 'system');
  await noOverflow(quiet, 'reduced-motion circumbinary system');
  check('reduced-motion circumbinary system preserves the honest architecture without CSS animation', await quiet.locator('.scene-canvas').evaluate((element) => element.dataset.systemArchitecture === 'circumbinary' && element.dataset.systemCompanionGeometry === 'IMAGINED' && element.dataset.systemSelectedOrbitAu === '0.7048') && await quiet.locator('.world-intro').evaluate((element) => getComputedStyle(element).animationName === 'none') && await quiet.locator('.journey-wipe').evaluate((element) => getComputedStyle(element).animationName === 'none'));
  await shot(quiet, 'desktop-system-circumbinary-reduced-motion');
  await quiet.goto(`${base}/?planet=HD+189733+b&view=planet&az=0&el=0.08`, { waitUntil: 'networkidle' });
  await ready(quiet, 'planet');
  check('gas giant receives bands, never solid terrain', await quiet.getByText(/Illustrative atmosphere · seed/).isVisible());
  check('reduced-motion removes CSS animation', await quiet.locator('.world-intro').evaluate((element) => getComputedStyle(element).animationName === 'none'));
  await shot(quiet, 'desktop-gas-giant-reduced-motion');
  await quiet.locator('.planet-actions').getByRole('button', { name: 'Share this world' }).click();
  await quiet.locator('.share-template-picker > button').filter({ hasText: 'Field Note' }).click();
  await quiet.locator('.share-preview[data-template="field-note"] img').waitFor({ timeout: 45_000 });
  check('reduced-motion Share dialog has no animation', await quiet.locator('.share-dialog').evaluate((element) => getComputedStyle(element).animationName === 'none'));
  const reducedDownloadEvent = quiet.waitForEvent('download', { timeout: 45_000 });
  await quiet.getByRole('button', { name: 'Download PNG' }).click();
  const reducedDownload = await reducedDownloadEvent;
  const reducedBytes = await readFile(await reducedDownload.path());
  check('reduced-motion exports a full-resolution Field Note PNG', reducedBytes.subarray(1, 4).toString() === 'PNG' && reducedBytes.readUInt32BE(16) === 2400 && reducedBytes.readUInt32BE(20) === 1800 && reducedBytes.length > 50_000, { bytes: reducedBytes.length });
  await reduced.close();

  const fallbackContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await fallbackContext.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      if (String(type).includes('webgl')) return null;
      return original.call(this, type, ...args);
    };
  });
  const fallbackPage = await fallbackContext.newPage();
  watch(fallbackPage, 'no-webgl');
  await fallbackPage.goto(base, { waitUntil: 'networkidle' });
  await fallbackPage.locator('.static-earth').waitFor();
  check('no-WebGL cold start renders a still Earth', await fallbackPage.locator('.app').getAttribute('data-view') === 'earth' && await fallbackPage.locator('.static-earth').isVisible());
  check('no-WebGL still Earth carries no boundary travel cue', await fallbackPage.locator('.scene-boundary-cue').count() === 0);
  await shot(fallbackPage, 'desktop-static-earth');
  await fallbackPage.getByRole('button', { name: 'Meet the ISS' }).click();
  await fallbackPage.getByTestId('static-iss').waitFor();
  const staticIssBefore = await fallbackPage.locator('[data-testid="static-iss"] [data-iss-marker]').getAttribute('data-teme-km');
  await fallbackPage.getByRole('button', { name: 'Next 10 minutes' }).click();
  await fallbackPage.waitForFunction((before) => document.querySelector('[data-testid="static-iss"] [data-iss-marker]')?.getAttribute('data-teme-km') !== before, staticIssBefore);
  check('no-WebGL ISS manual step updates independently propagated TEME geometry and its exact still label', await fallbackPage.locator('[data-testid="static-iss"] [data-iss-marker]').evaluate((element, expected) => {
    const actual = element.getAttribute('data-teme-km')?.split(',').map(Number) ?? [];
    return expected.length === actual.length && expected.every((value, index) => Math.abs(value - actual[index]) < 0.0000001);
  }, issVectorAt('2026-11-27T09:39:25.185Z')) && (await fallbackPage.getByTestId('static-iss').getAttribute('aria-label'))?.includes('09:39:25.185 UTC') && await fallbackPage.locator('.iss-status').getByText(/Still reconstruction/, { exact: false }).isVisible());
  await noOverflow(fallbackPage, 'no-WebGL ISS expedition');
  await shot(fallbackPage, 'desktop-static-earth-iss');
  await fallbackPage.getByRole('button', { name: 'Close ISS expedition' }).click();
  await fallbackPage.getByRole('button', { name: 'Meet the Moon' }).click();
  await fallbackPage.getByTestId('static-moon').waitFor();
  const staticMoonBefore = await fallbackPage.locator('[data-testid="static-moon"] [data-moon-marker]').getAttribute('data-eqj-au');
  await fallbackPage.getByRole('button', { name: 'Next 3 hours' }).click();
  await fallbackPage.waitForFunction((before) => document.querySelector('[data-testid="static-moon"] [data-moon-marker]')?.getAttribute('data-eqj-au') !== before, staticMoonBefore);
  check('no-WebGL Moon manual step updates independent EQJ/ECL geometry and its exact still label', await fallbackPage.locator('[data-testid="static-moon"] [data-moon-marker]').evaluate((element, expected) => {
    const eqj = element.getAttribute('data-eqj-au')?.split(',').map(Number) ?? [];
    const ecliptic = element.getAttribute('data-ecl-au')?.split(',').map(Number) ?? [];
    return expected.eqj.every((value, index) => Math.abs(value - eqj[index]) < 0.000000000001) && expected.ecliptic.every((value, index) => Math.abs(value - ecliptic[index]) < 0.000000000001);
  }, moonVectorAt('2026-12-18T03:00:00.000Z')) && (await fallbackPage.getByTestId('static-moon').getAttribute('aria-label'))?.includes('18 DEC 2026 · 03:00 UTC') && await fallbackPage.locator('.moon-expedition .iss-status').getByText(/Still reconstruction/, { exact: false }).isVisible());
  await noOverflow(fallbackPage, 'no-WebGL Moon expedition');
  await shot(fallbackPage, 'desktop-static-earth-moon');
  await fallbackPage.getByRole('button', { name: 'Close Moon expedition' }).click();
  await fallbackPage.getByRole('button', { name: 'Leave Earth' }).click();
  await fallbackPage.locator('.static-solar').waitFor();
  const staticSolarCopy = await fallbackPage.locator('.solar-copy p').textContent();
  check('no-WebGL journey reaches an honest still Solar System', await fallbackPage.locator('.app').getAttribute('data-view') === 'solar' && await fallbackPage.locator('.static-solar').isVisible() && staticSolarCopy?.includes('Still view · choose an instant below.') && !staticSolarCopy.includes('Drag to change your viewpoint.'));
  check('no-WebGL still Solar System carries no boundary travel cue', await fallbackPage.locator('.scene-boundary-cue').count() === 0);
  const staticMercuryBefore = await fallbackPage.locator('.static-solar [data-solar-body="Mercury"]').getAttribute('data-eqj-au');
  await fallbackPage.getByRole('button', { name: 'Next day', exact: true }).click();
  check('no-WebGL epoch stepping updates retained EQJ vectors and explicit still caption', await fallbackPage.locator('.static-solar [data-solar-body="Mercury"]').getAttribute('data-eqj-au') !== staticMercuryBefore && (await fallbackPage.locator('.static-solar svg').getAttribute('aria-label')).includes('27 NOV 2026 · 00:00 UTC') && await fallbackPage.locator('.static-solar [data-solar-body="Mercury"]').getAttribute('data-ecl-au') !== null);
  await noOverflow(fallbackPage, 'no-WebGL Solar System');
  await shot(fallbackPage, 'desktop-static-solar');
  const staticEarthBefore = await fallbackPage.locator('.static-solar [data-solar-body="Earth"]').evaluate((element) => ({ eqj: element.getAttribute('data-eqj-au'), ecl: element.getAttribute('data-ecl-au'), epoch: document.querySelector('.solar-time time')?.dateTime }));
  await fallbackPage.locator('.solar-worlds [data-solar-body="Earth"]').focus();
  await fallbackPage.keyboard.press('Enter');
  await fallbackPage.locator('.static-solar-approach').waitFor();
  const staticCloseStudy = await fallbackPage.locator('.static-solar-approach').evaluate((element) => ({ body: element.getAttribute('data-solar-approach'), eqj: element.getAttribute('data-eqj-au'), ecl: element.getAttribute('data-ecl-au'), epoch: document.querySelector('.solar-time time')?.dateTime, disclosure: document.querySelector('.static-solar-close-caption')?.textContent, surface: document.querySelector('.static-solar-close-body')?.getAttribute('aria-label') }));
  check('no-WebGL Solar close study retains exact selected-epoch EQJ/ECL vectors and explicitly discloses an enlarged schematic', staticCloseStudy.body === 'Earth' && staticCloseStudy.eqj === staticEarthBefore.eqj && staticCloseStudy.ecl === staticEarthBefore.ecl && staticCloseStudy.epoch === staticEarthBefore.epoch && staticCloseStudy.disclosure?.includes('enlarged schematic marker') && staticCloseStudy.surface?.includes('not an observed surface'), { before: staticEarthBefore, after: staticCloseStudy });
  await staticCloseLayout(fallbackPage, 'desktop no-WebGL Solar close study');
  await noOverflow(fallbackPage, 'no-WebGL Solar close study');
  await shot(fallbackPage, 'desktop-static-solar-approach-earth');
  await fallbackPage.setViewportSize({ width: 375, height: 812 });
  await staticCloseLayout(fallbackPage, 'mobile no-WebGL Solar close study');
  await noOverflow(fallbackPage, 'mobile no-WebGL Solar close study');
  await shot(fallbackPage, 'mobile-static-solar-approach');
  await fallbackPage.setViewportSize({ width: 1280, height: 800 });
  await fallbackPage.getByRole('button', { name: /Return to whole Solar System/ }).click();
  await fallbackPage.locator('.static-solar:not(.static-solar-approach)').waitFor();
  check('no-WebGL return restores the whole Solar still and unchanged selected epoch', await fallbackPage.locator('.scene-return').count() === 0 && await fallbackPage.locator('.static-solar [data-solar-body="Earth"]').evaluate((element, expected) => element.getAttribute('data-eqj-au') === expected.eqj && element.getAttribute('data-ecl-au') === expected.ecl && document.querySelector('.solar-time time')?.dateTime === expected.epoch, staticEarthBefore));
  await shot(fallbackPage, 'desktop-static-solar-returned');
  let releaseStaticCatalogue;
  const staticCatalogueGate = new Promise((resolve) => { releaseStaticCatalogue = resolve; });
  let staticCatalogueHeld = false;
  await fallbackPage.route('**/data/pscomppars.json', async (route) => {
    staticCatalogueHeld = true;
    await staticCatalogueGate;
    await route.continue();
  });
  await fallbackPage.getByRole('button', { name: 'Travel to nearby suns' }).click();
  await fallbackPage.locator('.loading-state').waitFor();
  check('no-WebGL dependent loading keeps the URL, suppresses fallback chrome, and exposes no empty neighbourhood', staticCatalogueHeld && fallbackPage.url().includes('view=neighbourhood') && await fallbackPage.locator('.static-neighbourhood').count() === 0 && await fallbackPage.locator('.fallback-notice').count() === 0);
  await shot(fallbackPage, 'desktop-static-catalogue-loading');
  releaseStaticCatalogue();
  await fallbackPage.locator('.static-neighbourhood').waitFor();
  await fallbackPage.unroute('**/data/pscomppars.json');
  check('no-WebGL Gaia fallback renders 384 traceable sources and discloses the unofficial six-source thread', await fallbackPage.locator('.static-neighbourhood .gaia-star').count() === 384 && await fallbackPage.locator('.static-neighbourhood [data-gaia-source]').count() === 384 && await fallbackPage.locator('.static-neighbourhood .gaia-star title').first().evaluate((element) => /^Gaia DR3 \d+:/.test(element.textContent ?? '')) && await fallbackPage.locator('.static-neighbourhood .gaia-reference-thread').getAttribute('data-source-ids') === patternIds.join(',') && (await fallbackPage.locator('.static-neighbourhood svg').getAttribute('aria-label'))?.includes('illustrative six-source thread, not an official constellation'));
  const staticBarnard = fallbackPage.locator(`.static-neighbourhood [data-gaia-source="${BARNARD_SOURCE_ID}"]`);
  const staticBarnardBefore = await staticBarnard.getAttribute('data-display-position');
  const staticNasaBefore = await fallbackPage.locator('.static-neighbourhood .nasa-exoplanet-host').evaluateAll((elements) => elements.map((element) => `${element.getAttribute('cx')},${element.getAttribute('cy')}`).join('|'));
  await noOverflow(fallbackPage, 'no-WebGL Gaia neighbourhood');
  await shot(fallbackPage, 'desktop-static-neighbourhood');
  await fallbackPage.setViewportSize({ width: 375, height: 812 });
  await noOverflow(fallbackPage, 'mobile no-WebGL Gaia neighbourhood');
  const mobileStaticNeighbourhood = await fallbackPage.evaluate(() => ({
    narrativeHeight: document.querySelector('.neighbourhood-copy').getBoundingClientRect().height,
    manipulationState: document.querySelector('.app')?.dataset.sceneManipulation ?? null,
    stillVisible: Boolean(document.querySelector('.static-neighbourhood')?.getBoundingClientRect().height),
  }));
  check('mobile no-WebGL neighbourhood retains compact narrative, course, method, and time controls without a manipulation state', mobileStaticNeighbourhood.narrativeHeight < 350 && mobileStaticNeighbourhood.manipulationState !== 'active' && mobileStaticNeighbourhood.stillVisible && await fallbackPage.getByRole('button', { name: 'Plot course for TRAPPIST-1' }).isVisible() && await fallbackPage.getByText('Catalogue & distance method', { exact: true }).isVisible() && await fallbackPage.locator('.gaia-time').isVisible(), mobileStaticNeighbourhood);
  await shot(fallbackPage, 'mobile-static-neighbourhood');
  await fallbackPage.setViewportSize({ width: 1280, height: 800 });
  await fallbackPage.getByRole('button', { name: 'Next 1,000 years' }).click();
  await fallbackPage.waitForFunction(({ before, sourceId }) => document.querySelector(`[data-gaia-source="${sourceId}"]`)?.getAttribute('data-display-position') !== before, { before: staticBarnardBefore, sourceId: BARNARD_SOURCE_ID });
  check('no-WebGL Gaia step changes actual SVG geometry and exact state with an honest still label', fallbackPage.url().includes('gaiaTime=1000') && await staticBarnard.getAttribute('data-display-position') !== staticBarnardBefore && (await fallbackPage.locator('.static-neighbourhood svg').getAttribute('aria-label'))?.includes('J2016.0 + 1,000 Julian years · TCB') && await fallbackPage.locator('.gaia-time').getByText(/Still reconstruction · same derived directions/).isVisible());
  check('no-WebGL Barnard SVG coordinates match independent selected-time math and fixed display radius', await staticBarnard.evaluate((element, expected) => {
    const display = element.getAttribute('data-display-position')?.split(',').map(Number) ?? [];
    return Math.abs(Number(element.getAttribute('data-ra-deg')) - expected.ra) < 1e-12 && Math.abs(Number(element.getAttribute('data-dec-deg')) - expected.dec) < 1e-12 && display.every((value, index) => Math.abs(value - expected.displayPosition[index]) < 1e-12) && Math.abs(Math.hypot(...display) - expected.displayRadius) < 1e-12 && Number(element.getAttribute('cx')) === display[0] && Number(element.getAttribute('cy')) === display[2];
  }, barnardAt1000));
  check('no-WebGL Gaia selected time leaves every independent NASA host coordinate unchanged', await fallbackPage.locator('.static-neighbourhood .nasa-exoplanet-host').evaluateAll((elements) => elements.map((element) => `${element.getAttribute('cx')},${element.getAttribute('cy')}`).join('|')) === staticNasaBefore);
  await shot(fallbackPage, 'desktop-static-gaia-selected-time');
  await fallbackPage.getByText('Catalogue & distance method', { exact: true }).click();
  await fallbackPage.waitForFunction(() => {
    const survey = document.querySelector('.gaia-survey-map img');
    const galaxy = document.querySelector('.milky-way-artwork img');
    return survey?.complete && survey.naturalWidth === 1500 && survey.naturalHeight === 750 && galaxy?.complete && galaxy.naturalWidth === 1000 && galaxy.naturalHeight === 1000;
  });
  check('no-WebGL method retains the same fixed-reference ESA image and all 384 exact points', await fallbackPage.locator('.gaia-survey-map img').getAttribute('src') === '/images/gaia-edr3-source-density.jpg' && await fallbackPage.locator('.gaia-survey-selection-point').count() === 384);
  check('no-WebGL method retains the complete local Milky Way artwork and equivalent imagined-view disclosure', await fallbackPage.locator('.milky-way-context').evaluate((figure) => {
    const image = figure.querySelector('img');
    return figure.dataset.status === 'IMAGINED' && figure.dataset.solarSystemLocation === 'SOURCE_ANNOTATED' && image?.getAttribute('src') === '/images/milky-way-gaia-2025-labelled.jpg' && image.complete && image.naturalWidth === 1000 && image.naturalHeight === 1000 && /nobody has photographed the Milky Way from outside/.test(figure.textContent ?? '') && document.querySelector('.static-neighbourhood') !== null;
  }));
  await fallbackPage.locator('.milky-way-context').scrollIntoViewIfNeeded();
  await shot(fallbackPage, 'desktop-static-milky-way-context');
  await fallbackPage.locator('.gaia-survey-context').scrollIntoViewIfNeeded();
  await shot(fallbackPage, 'desktop-static-gaia-method');
  await fallbackPage.getByLabel('Inspect by Gaia source ID').selectOption(BARNARD_SOURCE_ID);
  const staticInspectorText = await fallbackPage.locator('.gaia-inspector').textContent();
  check('no-WebGL source selector retains published distance and selected-time derived direction', staticInspectorText?.includes(`Gaia DR3 ${BARNARD_SOURCE_ID}`) && staticInspectorText.includes('J2016.0 distance') && staticInspectorText.includes(`${barnardAt1000.ra.toFixed(6)}° / ${barnardAt1000.dec.toFixed(6)}°`));
  await shot(fallbackPage, 'desktop-static-gaia-source');
  await fallbackPage.getByRole('button', { name: 'Close Gaia source inspector' }).click();
  await fallbackPage.getByRole('button', { name: 'Show the Galactic frame guides' }).click();
  await fallbackPage.locator('.static-neighbourhood .galactic-plane-guide').waitFor();
  check('no-WebGL Galactic frame draws the exact b = 0 polygon and Sun-defined centre marker with definitional disclosure', await fallbackPage.locator('.static-neighbourhood svg').evaluate((element, { expected, radius, centre, toleranceDeg, tolerancePos }) => {
    const polygon = element.querySelector('.galactic-plane-guide');
    const points = (polygon?.getAttribute('data-plane-display') ?? '').split('|').map((point) => point.split(',').map(Number));
    const marker = element.querySelector('.galactic-centre-guide');
    const markerDisplay = marker?.getAttribute('data-display-position')?.split(',').map(Number) ?? [];
    return polygon?.getAttribute('data-galactic-plane') === 'b0' && Number(polygon?.getAttribute('data-radius')) === radius && polygon?.getAttribute('data-segments') === '128' && points.length === expected.length && points.every((point, index) => point.every((value, axis) => Math.abs(value - expected[index][axis]) < tolerancePos)) && Math.abs(Number(marker?.getAttribute('data-ra-deg')) - centre.ra) < toleranceDeg && Math.abs(Number(marker?.getAttribute('data-dec-deg')) - centre.dec) < toleranceDeg && markerDisplay.length === 3 && markerDisplay.every((value, index) => Math.abs(value - centre.display[index]) < tolerancePos) && Number(marker?.querySelector('circle')?.getAttribute('cx')) === markerDisplay[0] && Number(marker?.querySelector('circle')?.getAttribute('cy')) === markerDisplay[2] && (marker?.querySelector('title')?.textContent ?? '').includes('definitional geometry, not an observed structure') && (element.getAttribute('aria-label') ?? '').includes('derived Galactic frame guides');
  }, { expected: galacticPlaneReference, radius: galacticGuideRadius, centre: galacticCentreReference, toleranceDeg: 0.000005, tolerancePos: 0.00001 }));
  await shot(fallbackPage, 'desktop-static-neighbourhood-galactic');
  const staticThreadBefore = await fallbackPage.locator('.static-neighbourhood .gaia-reference-thread').getAttribute('data-thread-display');
  await fallbackPage.getByRole('button', { name: 'Observe from Barnard’s Star' }).click();
  await fallbackPage.waitForFunction(() => document.querySelector('.static-neighbourhood svg')?.getAttribute('data-gaia-observer') === 'barnard');
  check('no-WebGL observer shift draws 383 sources, excludes observer self-direction, hides NASA hosts, and retains honest still copy', fallbackPage.url().includes('gaiaTime=1000&gaiaObserver=barnard') && await fallbackPage.locator('.static-neighbourhood .gaia-star').count() === 383 && await fallbackPage.locator(`.static-neighbourhood .gaia-star[data-gaia-source="${BARNARD_SOURCE_ID}"]`).count() === 0 && await fallbackPage.locator(`.static-neighbourhood .gaia-observer[data-gaia-source="${BARNARD_SOURCE_ID}"]`).count() === 1 && await fallbackPage.locator('.static-neighbourhood .nasa-exoplanet-host').count() === 0 && await fallbackPage.locator('.gaia-time').getByText(/Still reconstruction · same observer-relative derivation/).isVisible());
  check('no-WebGL shifted source matches independent relative vector, RA/Dec, model distance, and display geometry', await fallbackPage.locator(`.static-neighbourhood .gaia-star[data-gaia-source="${patternIds[0]}"]`).evaluate((element, expected) => {
    const display = element.getAttribute('data-display-position')?.split(',').map(Number) ?? [];
    const relative = element.getAttribute('data-relative-position-pc')?.split(',').map(Number) ?? [];
    return Math.abs(Number(element.getAttribute('data-ra-deg')) - expected.ra) < 1e-12 && Math.abs(Number(element.getAttribute('data-dec-deg')) - expected.dec) < 1e-12 && relative.every((value, index) => Math.abs(value - expected.relativePositionPc[index]) < 1e-12) && Math.abs(Number(element.getAttribute('data-observer-distance-pc')) - expected.observerDistancePc) < 1e-12 && display.every((value, index) => Math.abs(value - expected.displayPosition[index]) < 1e-12) && Number(element.getAttribute('cx')) === display[0] && Number(element.getAttribute('cy')) === display[2];
  }, patternBarnardAt1000[0]));
  check('no-WebGL six-source polygon and home marker match independent observer-relative geometry', await fallbackPage.locator('.static-neighbourhood svg').evaluate((element, { expected, home, beforeThread, ids }) => {
    const thread = element.querySelector('.gaia-reference-thread');
    const homeElement = element.querySelector('.gaia-home');
    const threadDisplay = thread?.getAttribute('data-thread-display')?.split('|').map((point) => point.split(',').map(Number)) ?? [];
    const homeDisplay = homeElement?.getAttribute('data-display-position')?.split(',').map(Number) ?? [];
    const homeRelative = homeElement?.getAttribute('data-relative-position-pc')?.split(',').map(Number) ?? [];
    return thread?.getAttribute('data-source-ids') === ids.join(',') && thread?.getAttribute('data-thread-display') !== beforeThread && threadDisplay.length === 6 && threadDisplay.every((point, index) => point.every((value, axis) => Math.abs(value - expected[index].displayPosition[axis]) < 1e-12)) && homeDisplay.every((value, index) => Math.abs(value - home.displayPosition[index]) < 1e-12) && homeRelative.every((value, index) => Math.abs(value - home.relativePositionPc[index]) < 1e-12) && Math.abs(Number(homeElement?.getAttribute('data-observer-distance-pc')) - home.observerDistancePc) < 1e-12;
  }, { expected: patternBarnardAt1000, home: homeBarnardAt1000, beforeThread: staticThreadBefore, ids: patternIds }));
  check('no-WebGL Barnard observer hides the Sun-defined centre marker but keeps the observer-invariant b = 0 polygon', await fallbackPage.locator('.static-neighbourhood .galactic-centre-guide').count() === 0 && await fallbackPage.locator('.static-neighbourhood .galactic-plane-guide').count() === 1);
  await shot(fallbackPage, 'desktop-static-gaia-barnard');
  await fallbackPage.getByRole('button', { name: 'Return to the Sun observer' }).click();
  await fallbackPage.waitForFunction(() => document.querySelector('.static-neighbourhood svg')?.getAttribute('data-gaia-observer') === 'sun');
  check('no-WebGL return restores 384 sources, 96 unchanged NASA hosts, and the observer-free exact URL', !fallbackPage.url().includes('gaiaObserver=') && fallbackPage.url().includes('gaiaTime=1000') && await fallbackPage.locator('.static-neighbourhood .gaia-star').count() === 384 && await fallbackPage.locator('.static-neighbourhood .nasa-exoplanet-host').count() === 96 && await fallbackPage.locator('.static-neighbourhood .nasa-exoplanet-host').evaluateAll((elements) => elements.map((element) => `${element.getAttribute('cx')},${element.getAttribute('cy')}`).join('|')) === staticNasaBefore);
  check('no-WebGL return to the Sun observer restores the centre marker under the overlay', await fallbackPage.locator('.static-neighbourhood .galactic-centre-guide').count() === 1);
  await fallbackPage.getByRole('button', { name: 'Hide the Galactic frame guides' }).click();
  check('no-WebGL Galactic frame toggle-off removes the still guides and the URL state', !fallbackPage.url().includes('galacticFrame') && await fallbackPage.locator('.static-neighbourhood .galactic-plane-guide').count() === 0 && await fallbackPage.locator('.static-neighbourhood .galactic-centre-guide').count() === 0);
  await fallbackPage.getByText('Catalogue & distance method', { exact: true }).click();
  await fallbackPage.getByLabel('Visit a NASA host').selectOption('TRAPPIST-1');
  await fallbackPage.locator('.static-system').waitFor();
  check('no-WebGL NASA host selector reaches the chosen seven-world system and its actual archive representative', await fallbackPage.locator('.app').getAttribute('data-view') === 'system' && await fallbackPage.locator('.static-system').isVisible() && fallbackPage.url().includes('planet=TRAPPIST-1+b') && await fallbackPage.locator('.world-intro h1').textContent() === 'TRAPPIST-1' && await fallbackPage.locator('.sibling-rail button').count() === 7);
  check('no-WebGL ready home state retains exact Sunward archive geometry and the published TRAPPIST-1 distance', await fallbackPage.locator('.static-system').evaluate((element, expected) => {
    const direction = element.getAttribute('data-system-home-direction')?.split(',').map(Number) ?? [];
    const projected = element.querySelector('[data-system-home-marker]')?.getAttribute('data-display-position')?.split(',').map(Number) ?? [];
    const planarLength = Math.hypot(expected.direction[0], expected.direction[2]);
    return element.getAttribute('data-system-home-status') === 'ready' && Number(element.getAttribute('data-system-home-distance-pc')) === expected.distance && direction.every((value, index) => Math.abs(value - expected.direction[index]) < 1e-12) && projected.every((value, index) => Math.abs(value - [expected.direction[0], expected.direction[2]][index] / planarLength * 24) < 1e-12) && element.querySelector('[data-system-home-note]')?.textContent?.includes(`${expected.distance.toFixed(2)} pc`);
  }, { direction: trappistHomeDirection, distance: trappistArchive.sy_dist }));
  await shot(fallbackPage, 'desktop-static-host-system');
  await fallbackPage.goto(`${base}/?planet=SPECULOOS-3+b&view=system&from=atlas`, { waitUntil: 'networkidle' });
  await fallbackPage.locator('.static-system').waitFor();
  check('no-WebGL unknown home state omits invented distance, direction, and Sunward marker', await fallbackPage.locator('.static-system').evaluate((element) => element.getAttribute('data-system-home-status') === 'unknown' && element.getAttribute('data-system-home-distance-pc') === null && element.getAttribute('data-system-home-direction') === null && element.querySelector('[data-system-home-marker]') === null && element.querySelector('[data-system-home-note]')?.textContent?.includes('Home direction unknown') && element.querySelector('[data-system-home-note]')?.textContent?.includes('no Sunward marker is invented')));
  await shot(fallbackPage, 'desktop-static-system-home-unknown');
  await fallbackPage.goto(`${base}/?planet=Kepler-16+b&view=system&from=atlas`, { waitUntil: 'networkidle' });
  await fallbackPage.locator('.static-system').waitFor();
  await noOverflow(fallbackPage, 'no-WebGL circumbinary system');
  check('no-WebGL circumbinary system retains exact architecture, an imagined marker, and a DOM planet alternative', await fallbackPage.locator('.static-system').evaluate((element) => element.getAttribute('data-system-architecture') === 'circumbinary' && element.getAttribute('data-system-star-count') === '2' && element.getAttribute('data-companion-geometry') === 'IMAGINED') && await fallbackPage.getByRole('img', { name: 'Illustrative companion-star marker; position, separation, and size are not measured' }).isVisible() && await fallbackPage.getByRole('button', { name: 'Select Kepler-16 b' }).count() === 1 && await fallbackPage.getByText('Two stars. Kepler-16 b orbits the binary.', { exact: true }).isVisible());
  await shot(fallbackPage, 'desktop-static-system-circumbinary');
  await fallbackPage.goto(`${base}/?planet=TRAPPIST-1+e&view=planet&az=0&el=0.08`, { waitUntil: 'networkidle' });
  await fallbackPage.locator('.static-planet').waitFor();
  check('no-WebGL fallback renders a still reconstruction', await fallbackPage.getByTestId('static-scene').isVisible());
  check('fallback explains the active rendering mode', await fallbackPage.getByText(/3D is unavailable/).isVisible());
  await fallbackPage.getByRole('button', { name: 'Inspect the evidence' }).click();
  check('fallback retains evidence inspection', await fallbackPage.getByRole('dialog').isVisible());
  await fallbackPage.keyboard.press('Escape');
  await shot(fallbackPage, 'desktop-static-fallback');
  await fallbackPage.locator('.planet-actions').getByRole('button', { name: 'Share this world' }).click();
  await fallbackPage.locator('.share-template-picker > button').filter({ hasText: 'Orbital Study' }).click();
  await fallbackPage.locator('.share-preview[data-template="orbital-study"] img').waitFor({ timeout: 45_000 });
  const fallbackDownloadEvent = fallbackPage.waitForEvent('download', { timeout: 45_000 });
  await fallbackPage.getByRole('button', { name: 'Download PNG' }).click();
  const fallbackDownload = await fallbackDownloadEvent;
  const fallbackBytes = await readFile(await fallbackDownload.path());
  check('no-WebGL static renderer exports a high-resolution Orbital Study PNG', fallbackBytes.subarray(1, 4).toString() === 'PNG' && fallbackBytes.readUInt32BE(16) === 2200 && fallbackBytes.readUInt32BE(20) === 2200 && fallbackBytes.length > 50_000 && await fallbackPage.getByTestId('static-scene').isVisible(), { bytes: fallbackBytes.length });
  await shot(fallbackPage, 'desktop-static-share');
  await fallbackPage.keyboard.press('Escape');
  await fallbackPage.goto(`${base}/?view=atlas`, { waitUntil: 'networkidle' });
  await fallbackPage.locator('.static-atlas').waitFor();
  await exerciseDiscoveryMap(fallbackPage, 'no-WebGL Atlas', { capturePrefix: 'desktop-static-discovery' });
  await exerciseConstellationsStory(fallbackPage, 'no-WebGL', { staticMode: true, capturePrefix: 'desktop-static-story' });
  await exerciseMovingSkyStory(fallbackPage, 'no-WebGL', { staticMode: true, capturePrefix: 'desktop-static-moving-sky' });
  await exerciseLookingBackStory(fallbackPage, 'no-WebGL', { staticMode: true, capturePrefix: 'desktop-static-looking-back' });
  await exerciseYouAreHereStory(fallbackPage, 'no-WebGL', { staticMode: true, capturePrefix: 'desktop-static-you-are-here' });
  await exerciseWorldStory(fallbackPage, 'no-WebGL', { staticMode: true, capturePrefix: 'desktop-static-world-story' });
  await fallbackContext.close();

  const localContext = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const localPage = await localContext.newPage();
  watch(localPage, 'catalogue-free-local');
  const localCatalogueRequests = observeCatalogueRequests(localPage);
  await localPage.goto(`${base}/?story=looking-back&storyStep=1`, { waitUntil: 'networkidle' });
  await ready(localPage, 'earth');
  await localPage.getByRole('button', { name: 'Share this moment' }).click();
  await localPage.getByRole('dialog').waitFor();
  check('cold Earth authored-story Share works without a catalogue', await localPage.locator('#story-exact-link').inputValue() === `${base}/?story=looking-back&storyStep=1` && await localPage.getByText('NASA Blue Marble composite · enlarged local portrait · not a live cloud view', { exact: true }).isVisible());
  await shot(localPage, 'desktop-catalogue-free-earth-story-share');
  await localPage.keyboard.press('Escape');
  await localPage.goto(`${base}/?view=solar&story=you-are-here&storyStep=2`, { waitUntil: 'networkidle' });
  await ready(localPage, 'solar');
  check('cold Solar authored story opens independently at its exact destination', localPage.url() === `${base}/?view=solar&story=you-are-here&storyStep=2` && await localPage.locator('.solar-copy').getAttribute('data-story-step') === '2');
  await shot(localPage, 'desktop-catalogue-free-solar-story');
  await localPage.getByRole('button', { name: 'Share this moment' }).click();
  await localPage.getByRole('dialog').waitFor();
  check('cold Solar authored-story Share works without a catalogue', await localPage.locator('#story-exact-link').inputValue() === `${base}/?view=solar&story=you-are-here&storyStep=2` && await localPage.getByText('Derived selected-epoch geometry · enlarged bodies · logarithmic distances', { exact: true }).isVisible());
  await shot(localPage, 'desktop-catalogue-free-solar-story-share');
  await localPage.keyboard.press('Escape');
  check('Earth and Solar stories plus both Share dialogs make zero NASA catalogue requests', catalogueRequestTotal(localCatalogueRequests()) === 0, localCatalogueRequests());
  await localContext.close();

  const loadingContext = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
  const loadingPage = await loadingContext.newPage();
  watch(loadingPage, 'catalogue-loading');
  const loadingRequests = observeCatalogueRequests(loadingPage);
  let releaseAtlas;
  const atlasGate = new Promise((resolve) => { releaseAtlas = resolve; });
  let atlasHeld = false;
  await loadingPage.route('**/data/pscomppars.json', async (route) => {
    atlasHeld = true;
    await atlasGate;
    await route.continue();
  });
  await loadingPage.goto(`${base}/?view=atlas`, { waitUntil: 'domcontentloaded' });
  await loadingPage.locator('.loading-state').waitFor();
  await loadingPage.evaluate(() => { window.__catalogueLoadingCanvas = document.querySelector('.scene-canvas canvas'); });
  check('held Atlas request shows explicit loading, preserves the exact URL, and exposes no partial atlas or counts', atlasHeld && loadingPage.url() === `${base}/?view=atlas` && await loadingPage.getByText('Reading the preserved NASA Exoplanet Archive snapshot for this destination…', { exact: true }).isVisible() && await loadingPage.locator('.atlas-intro, .search-dock, .catalogue-count, .static-atlas').count() === 0);
  check('catalogue loading suppresses retained-scene wayfinding and boundary instrumentation', await loadingPage.locator('.scene-canvas').getAttribute('data-catalogue-pending') === 'true' && await loadingPage.locator('.scene-range-cue, .scene-home-cue, .scene-boundary-cue').evaluateAll((elements) => elements.every((element) => element.hidden)));
  check('reduced-motion catalogue loading has no CSS animation', await loadingPage.locator('.loading-state > svg').evaluate((element) => getComputedStyle(element).animationName === 'none') && await loadingPage.locator('.loading-line').evaluate((element) => getComputedStyle(element, '::after').animationName === 'none'));
  await shot(loadingPage, 'desktop-catalogue-loading-reduced-motion');
  await loadingPage.setViewportSize({ width: 375, height: 812 });
  await noOverflow(loadingPage, 'mobile catalogue loading');
  await shot(loadingPage, 'mobile-catalogue-loading');
  await loadingPage.setViewportSize({ width: 1280, height: 800 });
  releaseAtlas();
  await ready(loadingPage, 'atlas');
  await loadingPage.unroute('**/data/pscomppars.json');
  const loadedRequests = loadingRequests();
  check('released Atlas request reaches all 6,473 rows on the same canvas with one request per file', await loadingPage.locator('.catalogue-count').getByText('6,473', { exact: true }).isVisible() && await loadingPage.evaluate(() => window.__OTHER_WORLDS__?.planets === 6473 && window.__catalogueLoadingCanvas === document.querySelector('.scene-canvas canvas')) && catalogueFiles.every((file) => loadedRequests[file] === 1), loadedRequests);
  await shot(loadingPage, 'desktop-catalogue-loaded-atlas');
  await loadingContext.close();

  const errorContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const errorPage = await errorContext.newPage();
  const errorRequests = observeCatalogueRequests(errorPage);
  await errorPage.route('**/data/pscomppars.json', (route) => route.abort());
  const failedDestination = `${base}/?planet=TRAPPIST-1+e&view=planet&mode=observatory`;
  await errorPage.goto(failedDestination, { waitUntil: 'networkidle' });
  check('catalogue failure shows a route-scoped error without a partial destination', await errorPage.getByText('This destination could not be opened.').isVisible() && errorPage.url() === failedDestination && await errorPage.locator('.world-intro, .planet-actions, .static-planet').count() === 0 && await errorPage.locator('.scene-range-cue, .scene-home-cue, .scene-boundary-cue').evaluateAll((elements) => elements.every((element) => element.hidden)));
  await shot(errorPage, 'desktop-catalogue-error');
  await errorPage.setViewportSize({ width: 375, height: 812 });
  await noOverflow(errorPage, 'mobile catalogue error');
  await shot(errorPage, 'mobile-catalogue-error');
  await errorPage.setViewportSize({ width: 1280, height: 800 });
  const requestsBeforeEarthReturn = catalogueRequestTotal(errorRequests());
  await errorPage.getByRole('button', { name: 'Return to Earth', exact: true }).click();
  await ready(errorPage, 'earth');
  await errorPage.waitForTimeout(450);
  check('Return to Earth reaches the independent shell after failure without new catalogue requests', await errorPage.locator('.earth-copy').isVisible() && await errorPage.locator('.error-state, .loading-state').count() === 0 && await errorPage.evaluate(() => window.__OTHER_WORLDS__?.planets === 0) && catalogueRequestTotal(errorRequests()) === requestsBeforeEarthReturn, errorRequests());
  await shot(errorPage, 'desktop-catalogue-error-return-earth');
  await errorPage.goto(failedDestination, { waitUntil: 'networkidle' });
  await errorPage.getByText('This destination could not be opened.').waitFor();
  await errorPage.unroute('**/data/pscomppars.json');
  await errorPage.getByRole('button', { name: 'Try the snapshot again' }).click();
  await ready(errorPage, 'planet');
  check('data-error retry preserves the exact Observatory destination and recovers the complete snapshot', errorPage.url() === failedDestination && await errorPage.getByRole('dialog').isVisible() && await errorPage.evaluate(() => window.__OTHER_WORLDS__?.planets === 6473));
  check('rejected catalogue transactions are evicted and Retry starts four fresh requests', catalogueRequestTotal(errorRequests()) === 12 && catalogueFiles.every((file) => errorRequests()[file] === 3), errorRequests());
  await shot(errorPage, 'desktop-catalogue-retry-observatory');
  await errorContext.close();

  check('zero uncaught page errors', pageErrors.length === 0, pageErrors);
  check('zero console errors in normal journeys', consoleErrors.length === 0, consoleErrors);
  check('zero failed HTTP responses', failedResponses.length === 0, failedResponses);
} catch (error) {
  check('browser validation completed without exception', false, error instanceof Error ? error.stack : String(error));
} finally {
  if (browser) await browser.close();
  await stopServer(server);
  let stopped = false;
  try { await fetch(base, { signal: AbortSignal.timeout(1200) }); } catch { stopped = true; }
  check('local validation server and descendants stopped', stopped);
  const report = {
    validatedAt: new Date().toISOString(),
    mode,
    baseUrl: base,
    checks,
    consoleErrors,
    pageErrors,
    failedResponses,
    performance,
    screenshots: (await import('node:fs/promises')).readdir(evidenceDir).then((files) => files.filter((file) => file.endsWith('.png')).sort()),
    passed: checks.every((item) => item.pass),
  };
  report.screenshots = await report.screenshots;
  await writeFile(path.join(evidenceDir, 'browser-report.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`Browser report: ${report.passed ? 'PASS' : 'FAIL'} (${checks.filter((item) => item.pass).length}/${checks.length} checks)`);
  if (!report.passed) process.exitCode = 1;
}
