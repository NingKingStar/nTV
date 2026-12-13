/* eslint-disable @typescript-eslint/no-explicit-any */

import { getNextApiKey } from './tmdb.client';
import { tmdbRequest } from './tmdb-request';

export interface TMDBSearchResult {
  id: number;
  title?: string; // 电影
  name?: string; // 电视剧
  poster_path: string | null;
  release_date?: string;
  first_air_date?: string;
  overview: string;
  vote_average: number;
  media_type: 'movie' | 'tv';
}

interface TMDBSearchResponse {
  results: TMDBSearchResult[];
  page: number;
  total_pages: number;
  total_results: number;
}

/**
 * 搜索 TMDB (电影+电视剧)
 */
export async function searchTMDB(
  apiKey: string,
  query: string,
  proxy?: string,
  year?: number,
  reverseProxyBaseUrl?: string
): Promise<{ code: number; result: TMDBSearchResult | null }> {
  try {
    const actualKey = getNextApiKey(apiKey);
    if (!actualKey) {
      return { code: 400, result: null };
    }

    // 使用 multi search 同时搜索电影和电视剧
    let url = `/3/search/multi?language=zh-CN&query=${encodeURIComponent(query)}&page=1`;

    // 如果提供了年份，添加到搜索参数中
    if (year) {
      url += `&year=${year}`;
    }

    // 使用统一的 fetch 函数
    const response = await tmdbRequest(url, actualKey, proxy, reverseProxyBaseUrl);

    if (!response.ok) {
      console.error('TMDB 搜索失败:', response.status);
      return { code: response.status, result: null };
    }

    const data: TMDBSearchResponse = response.data as TMDBSearchResponse;

    // 过滤出电影和电视剧，取第一个结果
    const validResults = data.results.filter(
      (item) => item.media_type === 'movie' || item.media_type === 'tv'
    );

    if (validResults.length === 0) {
      return { code: 404, result: null };
    }

    return {
      code: 200,
      result: validResults[0],
    };
  } catch {
    console.error('TMDB 搜索异常:');
    return { code: 500, result: null };
  }
}

/**
 * TMDB 季度信息
 */
export interface TMDBSeasonInfo {
  id: number;
  name: string;
  season_number: number;
  episode_count: number;
  air_date: string | null;
  poster_path: string | null;
  overview: string;
}

/**
 * TMDB 电视剧详情（包含季度列表）
 */
interface TMDBTVDetails {
  id: number;
  name: string;
  seasons: TMDBSeasonInfo[];
  number_of_seasons: number;
  poster_path: string | null;
  first_air_date: string;
  overview: string;
  vote_average: number;
}

/**
 * 获取电视剧的季度列表
 */
export async function getTVSeasons(
  apiKey: string,
  tvId: number,
  proxy?: string,
  reverseProxyBaseUrl?: string
): Promise<{ code: number; seasons: TMDBSeasonInfo[] | null }> {
  try {
    const actualKey = getNextApiKey(apiKey);
    if (!actualKey) {
      return { code: 400, seasons: null };
    }

    const url = `/3/tv/${tvId}?language=zh-CN`;

    const response = await tmdbRequest(url, actualKey, proxy, reverseProxyBaseUrl);

    if (!response.ok) {
      console.error('TMDB 获取电视剧详情失败:', response.status);
      return { code: response.status, seasons: null };
    }

    const data: TMDBTVDetails = response.data as TMDBTVDetails;

    // 过滤掉特殊季度（如 Season 0 通常是特别篇）
    const validSeasons = data.seasons.filter((season) => season.season_number > 0);

    return {
      code: 200,
      seasons: validSeasons,
    };
  } catch {
    console.error('TMDB 获取季度列表异常:');
    return { code: 500, seasons: null };
  }
}

/**
 * 获取电视剧特定季度的详细信息
 */
export async function getTVSeasonDetails(
  apiKey: string,
  tvId: number,
  seasonNumber: number,
  proxy?: string,
  reverseProxyBaseUrl?: string
): Promise<{ code: number; season: TMDBSeasonInfo | null }> {
  try {
    const actualKey = getNextApiKey(apiKey);
    if (!actualKey) {
      return { code: 400, season: null };
    }

    const url = `/3/tv/${tvId}/season/${seasonNumber}?language=zh-CN`;

    const response = await tmdbRequest(url, actualKey, proxy, reverseProxyBaseUrl);

    if (!response.ok) {
      console.error('TMDB 获取季度详情失败:', response.status);
      return { code: response.status, season: null };
    }

    const data: TMDBSeasonInfo = response.data as TMDBSeasonInfo;

    return {
      code: 200,
      season: data,
    };
  } catch {
    console.error('TMDB 获取季度详情异常:');
    return { code: 500, season: null };
  }
}

/**
 * TMDB 集数剧照
 */
export interface TMDBEpisodeStill {
  file_path: string;
  width: number;
  height: number;
  aspect_ratio?: number;
  vote_average?: number;
  vote_count?: number;
}

/**
 * 获取电视剧某一集的剧照
 */
export async function getTVEpisodeImages(
  apiKey: string,
  tvId: number,
  seasonNumber: number,
  episodeNumber: number,
  proxy?: string,
  reverseProxyBaseUrl?: string
): Promise<{ code: number; stills: TMDBEpisodeStill[] | null }> {
  try {
    const actualKey = getNextApiKey(apiKey);
    if (!actualKey) {
      return { code: 400, stills: null };
    }

    const url = `/3/tv/${tvId}/season/${seasonNumber}/episode/${episodeNumber}/images`;

    const response = await tmdbRequest(url, actualKey, proxy, reverseProxyBaseUrl);

    if (!response.ok) {
      console.error('TMDB 获取集数剧照失败:', response.status);
      return { code: response.status, stills: null };
    }

    const data = (response.data) as { stills?: TMDBEpisodeStill[] };

    const stills = (data.stills || []).sort((a, b) => {
      const voteDiff = (b.vote_average || 0) - (a.vote_average || 0);
      if (voteDiff !== 0) return voteDiff;
      return (b.vote_count || 0) - (a.vote_count || 0);
    });

    return {
      code: 200,
      stills,
    };
  } catch {
    console.error('TMDB 获取集数剧照异常:');
    return { code: 500, stills: null };
  }
}
