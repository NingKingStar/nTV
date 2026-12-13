/* eslint-disable @typescript-eslint/no-explicit-any, no-console */

import { NextRequest, NextResponse } from 'next/server';

import { getAuthInfoFromCookie } from '@/lib/auth';
import { getConfig } from '@/lib/config';
import { getTMDBMovieDetails, getTMDBTVDetails } from '@/lib/tmdb.client';
import { getTmdbKey } from '@/lib/tmdb-credentials';

export const runtime = 'nodejs';

/**
 * GET /api/tmdb/detail?id=xxx&type=movie|tv
 * 获取TMDB详情
 */
export async function GET(request: NextRequest) {
  try {
    const authInfo = getAuthInfoFromCookie(request);
    if (!authInfo || !authInfo.username) {
      return NextResponse.json({ error: '未授权' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    const type = searchParams.get('type') || 'movie';

    if (!id) {
      return NextResponse.json({ error: '缺少ID参数' }, { status: 400 });
    }

    const config = await getConfig();
    const tmdbApiKey = getTmdbKey(config.SiteConfig);
    const tmdbProxy = config.SiteConfig.TMDBProxy;
    const tmdbReverseProxy = config.SiteConfig.TMDBReverseProxy;

    if (!tmdbApiKey) {
      return NextResponse.json(
        { error: 'TMDB API Key 未配置' },
        { status: 400 }
      );
    }

    const response =
      type === 'movie'
        ? await getTMDBMovieDetails(tmdbApiKey, parseInt(id), tmdbProxy, tmdbReverseProxy)
        : await getTMDBTVDetails(tmdbApiKey, parseInt(id), tmdbProxy, tmdbReverseProxy);

    if (response.code !== 200 || !response.details) {
      return NextResponse.json(
        { error: 'TMDB 详情获取失败', code: response.code },
        { status: response.code }
      );
    }

    return NextResponse.json(response.details);
  } catch {
    return NextResponse.json(
      { error: '获取详情失败' },
      { status: 500 }
    );
  }
}
