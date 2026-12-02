import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { env } from '../config/env.js';

export const downloadsRouter = Router();

downloadsRouter.get('/android-apk', (_req, res) => {
  const localReleasePath = path.resolve(process.cwd(), 'releases', 'VitalTrack-release.apk');
  if (fs.existsSync(localReleasePath)) {
    res.download(localReleasePath, 'VitalTrack-release.apk');
    return;
  }
  res.redirect(302, env.androidApkUrl);
});

downloadsRouter.get('/android-apk/info', (_req, res) => {
  const localReleasePath = path.resolve(process.cwd(), 'releases', 'VitalTrack-release.apk');
  res.json({
    available: true,
    downloadUrl: '/api/downloads/android-apk',
    externalUrl: env.androidApkUrl,
    localFileExists: fs.existsSync(localReleasePath),
  });
});
