import { Router } from 'express';
import { env } from '../config/env.js';

export const appVersionRouter = Router();

interface CachedReleaseInfo {
  latestVersion: string;
  tagName: string;
  downloadUrl: string;
  releaseUrl: string;
  releaseNotes: string;
  publishedAt: string | null;
  fetchedAt: number;
}

let cachedRelease: CachedReleaseInfo | null = null;
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes

export async function fetchLatestGithubRelease(): Promise<CachedReleaseInfo> {
  if (cachedRelease && Date.now() - cachedRelease.fetchedAt < CACHE_TTL_MS) {
    return cachedRelease;
  }

  const fallback: CachedReleaseInfo = {
    latestVersion: '1.1.0',
    tagName: 'v1.1.0',
    downloadUrl: '/api/downloads/android-apk',
    releaseUrl: `https://github.com/${env.githubRepo}/releases/latest`,
    releaseNotes: 'VitalTrack Android release',
    publishedAt: null,
    fetchedAt: Date.now(),
  };

  try {
    const resp = await fetch(
      `https://api.github.com/repos/${env.githubRepo}/releases/latest`,
      {
        headers: {
          'User-Agent': 'VitalTrack-Backend',
          Accept: 'application/vnd.github+json',
        },
        signal: AbortSignal.timeout(3000),
      },
    );
    if (!resp.ok) {
      return cachedRelease || fallback;
    }

    const data = (await resp.json()) as {
      tag_name?: string;
      html_url?: string;
      body?: string;
      published_at?: string;
      assets?: { name?: string; browser_download_url?: string }[];
    };

    const tagName = data.tag_name || 'v1.1.0';
    const latestVersion = tagName.replace(/^v/i, '').trim() || '1.1.0';
    const apkAsset = data.assets?.find((a) => a.name?.endsWith('.apk'));

    cachedRelease = {
      latestVersion,
      tagName,
      downloadUrl: apkAsset?.browser_download_url || env.androidApkUrl,
      releaseUrl: data.html_url || fallback.releaseUrl,
      releaseNotes: data.body || 'Bug fixes and performance improvements.',
      publishedAt: data.published_at || null,
      fetchedAt: Date.now(),
    };
    return cachedRelease;
  } catch {
    return cachedRelease || fallback;
  }
}

appVersionRouter.get('/version', async (_req, res) => {
  const info = await fetchLatestGithubRelease();
  res.json({
    latestVersion: info.latestVersion,
    tagName: info.tagName,
    downloadUrl: '/api/downloads/android-apk',
    directReleaseAssetUrl: info.downloadUrl,
    releaseUrl: info.releaseUrl,
    releaseNotes: info.releaseNotes,
    publishedAt: info.publishedAt,
  });
});
