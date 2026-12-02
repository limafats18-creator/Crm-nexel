import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth/session';
import { homeRouteFor } from '@/lib/navigation';

/**
 * Raiz: encaminha para o destino correto conforme o papel.
 * Sem sessão, o middleware já redirecionou para /login.
 */
export default async function RootPage() {
  const session = await getSession();
  if (!session) redirect('/login');
  redirect(homeRouteFor(session.user.role));
}
