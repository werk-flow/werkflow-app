import { Suspense } from 'react';
import { redirect } from 'next/navigation';

import { getSupabaseServerSession } from '@/lib/supabase/server';
import { getCachedUser } from '@/lib/data/cached';
import { getAuthenticatedRedirectPath } from '@/lib/auth/redirects';

type HomeProps = { searchParams: Promise<{ next?: string | string[] }> };

export default function Home({ searchParams }: HomeProps) {
  return (
    <Suspense fallback={null}>
      <HomeRedirect searchParams={searchParams} />
    </Suspense>
  );
}

async function HomeRedirect({ searchParams }: HomeProps) {
  const { session } = await getSupabaseServerSession();

  if (!session) {
    redirect('/login');
  }

  const {
    data: { user },
  } = await getCachedUser();
  if (!user) {
    redirect('/login');
  }

  redirect(await getAuthenticatedRedirectPath(user.id, (await searchParams).next));
  return null;
}
