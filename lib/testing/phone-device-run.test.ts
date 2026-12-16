// A permission of the built app that no one named fails the device job, and a flow names the user flow it covers.
// check:changed scans apps/mobile/e2e/flows/**
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  androidPermissions,
  iosUsageDescriptions,
  permissionProblems,
} from '../../apps/mobile/e2e/permissions';

test('a permission off the list fails, and so does a listed one the app no longer holds', () => {
  const dump = [
    'package: app.werkflow.mobile',
    'permission: app.werkflow.mobile.OWN',
    "uses-permission: name='app.werkflow.mobile.OWN'",
    "uses-permission: name='android.permission.INTERNET'",
    "uses-permission: name='android.permission.WRITE_EXTERNAL_STORAGE' maxSdkVersion='28'",
    "uses-permission-sdk-23: name='android.permission.CAMERA'",
  ].join('\n');
  const found = androidPermissions(dump);
  expect(found).toEqual([
    'android.permission.INTERNET',
    'android.permission.WRITE_EXTERNAL_STORAGE',
    'android.permission.CAMERA',
  ]);
  const allowed = Object.fromEntries(found.map((name) => [name, 'A reason.']));
  expect(permissionProblems(found, allowed)).toEqual([]);
  expect(permissionProblems([...found, 'android.permission.RECORD_AUDIO'], allowed)).toEqual([
    'android.permission.RECORD_AUDIO is not on the list',
  ]);
  expect(permissionProblems(found.slice(1), allowed)).toEqual([
    'android.permission.INTERNET is on the list, but the app does not hold it',
  ]);
});

test('iOS names a usage description per Info.plist key, and an unreadable plist fails', () => {
  const plist = {
    CFBundleName: 'WerkFlow',
    NSCameraUsageDescription: 'Fotos für den Auftrag.',
    NSLocationTemporaryUsageDescriptionDictionary: { Einsatz: 'Standort für deinen Einsatz.' },
  };
  expect(iosUsageDescriptions(plist)).toEqual([
    'NSCameraUsageDescription',
    'NSLocationTemporaryUsageDescriptionDictionary',
  ]);
  expect(() => iosUsageDescriptions(null)).toThrow('no dictionary');
});

test('every flow names the user flow it covers', () => {
  const folder = join(import.meta.dir, '../../apps/mobile/e2e/flows');
  const flows = readdirSync(folder);
  expect(flows.length).toBeGreaterThan(0);
  for (const flow of flows)
    expect(readFileSync(join(folder, flow), 'utf8'), flow).toMatch(/^tags:\n {2}- [A-Z0-9-]+-F\d{2}$/m);
});
