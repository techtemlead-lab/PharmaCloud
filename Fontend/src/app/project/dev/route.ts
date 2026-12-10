import { NextResponse } from 'next/server';

const PROJECT_DEV_INFO = {
  projectName: 'PharmaCloud — Multi-Tenant Pharmacy SaaS',
  developer: {
    name: 'Tanvir Rahaman Fuad',
    role: 'Full Stack Developer',
    'phone&whatsapp': '01307629936',
    email: 'tntanvir2382018@gmail.com',
    website: 'https://tntanvirr.vercel.app/',
    projectStartDate: '2026-12-03',
  },
} as const;

/**
 * Public metadata endpoint returning project and developer information as formatted JSON.
 */
export async function GET(): Promise<NextResponse> {
  return new NextResponse(JSON.stringify(PROJECT_DEV_INFO, null, 2), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
