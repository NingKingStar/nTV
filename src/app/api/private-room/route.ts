import { createHmac, randomUUID } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';

import { getAuthInfoFromCookie } from '@/lib/auth';
import { getAvailableApiSites } from '@/lib/config';
import { db } from '@/lib/db';
import { stageSources } from '@/lib/private-rooms';
import { verifyRefreshToken } from '@/lib/refresh-token';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const headers = { 'Cache-Control': 'private, no-store' };
  const reject = (status: number) =>
    NextResponse.json({ available: false }, { status, headers });
  const secret = process.env.NTV_ROOM_SIGNING_SECRET;
  if (
    !secret ||
    process.env.NTV_PRIVATE_ROOMS !== 'true' ||
    process.env.NEXT_PUBLIC_STORAGE_TYPE !== 'redis'
  )
    return reject(404);
  const auth = getAuthInfoFromCookie(request);
  if (
    !auth?.username ||
    !auth.tokenId ||
    !auth.refreshToken ||
    !auth.refreshExpires ||
    auth.refreshExpires <= Date.now() ||
    !(await verifyRefreshToken(auth.username, auth.tokenId, auth.refreshToken))
  )
    return reject(401);
  if (auth.username === process.env.USERNAME) {
    if (auth.role !== 'owner') return reject(403);
  } else {
    const account = await db.getUserInfoV2(auth.username);
    if (!account || account.banned || account.role !== auth.role)
      return reject(403);
  }
  const nonce = randomUUID();
  const sites = await getAvailableApiSites(auth.username);
  if (
    !stageSources(
      nonce,
      sites.map((site) => site.key)
    )
  )
    return reject(503);
  const payload = Buffer.from(
    JSON.stringify({
      user: auth.username,
      nonce,
      expires: Date.now() + 30000,
      until: Math.min(auth.refreshExpires, Date.now() + 15 * 60000),
    })
  ).toString('base64url');
  const signature = createHmac('sha256', secret)
    .update(payload)
    .digest('base64url');
  return NextResponse.json(
    { protocol: 1, ticket: payload + '.' + signature },
    { headers }
  );
}
