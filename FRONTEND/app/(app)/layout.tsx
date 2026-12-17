'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { authService } from '@/services/api';
import { Role, type User } from '@/types';
import { cn } from '@/lib/utils';
import {
  LayoutDashboard, Users, FileText, Wallet, Receipt,
  CheckSquare, TrendingDown, Package, Settings, LogOut,
  Menu, X, Building2, FolderKanban, ShieldCheck, AlertTriangle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';

// ─── Definição de menus por perfil ───────────────────────────────────────────

const ERP_NAV = [
  { href: '/dashboard',          label: 'Dashboard',     icon: LayoutDashboard, adminOnly: false },
  { href: '/clientes',           label: 'Clientes',       icon: Users,           adminOnly: false },
  { href: '/orcamentos',         label: 'Orçamentos',     icon: FileText,        adminOnly: false },
  { href: '/financeiro',         label: 'Financeiro',     icon: Wallet,          adminOnly: false },
  { href: '/faturas',            label: 'Faturas',        icon: Receipt,         adminOnly: false },
  { href: '/projetos',           label: 'Projetos',       icon: CheckSquare,     adminOnly: false },
  { href: '/despesas',           label: 'Despesas',       icon: TrendingDown,    adminOnly: false },
  { href: '/estoque',            label: 'Estoque',        icon: Package,         adminOnly: false },
  { href: '/configuracoes',      label: 'Configurações',  icon: Settings,        adminOnly: false },
  { href: '/admin/aprovacoes',   label: 'Aprovações',     icon: ShieldCheck,     adminOnly: true  },
];

const PORTAL_NAV = [
  { href: '/projetos',       label: 'Meus Projetos',  icon: FolderKanban },
  { href: '/meu-prestador',  label: 'Meu Prestador',  icon: Building2    },
];

function getNavItems(role: Role | string | undefined) {
  return role === Role.Cliente ? PORTAL_NAV : ERP_NAV;
}

function getBranding(role: Role | string | undefined) {
  if (role === Role.Cliente) {
    return { emoji: '📁', title: 'Portal do Cliente', subtitle: 'Seus projetos' };
  }
  return { emoji: '🏢', title: 'Gestão Empresarial', subtitle: 'ERP / CRM' };
}

// ─── Layout ───────────────────────────────────────────────────────────────────

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router   = useRouter();
  const [user, setUser]               = useState<User | null>(null);
  const [loading, setLoading]         = useState(true);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => {
    const token      = authService.getToken();
    const storedUser = authService.getCurrentUser() as User | null;

    const isDemoToken = token === 'demo-token-local' || token === 'demo-session';
    const isJwt       = !!token && token.split('.').length === 3;

    if (!token || (!isDemoToken && !isJwt)) {
      router.replace('/login');
      return;
    }

    setUser(storedUser ?? {
      id: 'demo', name: 'Administrador Demo',
      email: 'admin@admin.com', role: Role.Admin,
    });
    setLoading(false);
  }, [router]);

  const logout = () => {
    authService.logout();
    router.replace('/login');
  };

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  const navItems = getNavItems(user?.role);
  const brand    = getBranding(user?.role);
  const initials = user?.name
    ? user.name.split(' ').slice(0, 2).map((n) => n[0]).join('').toUpperCase()
    : 'U';

  const roleBadge: Record<string, string> = {
    [Role.Admin]:     'ADMIN',
    [Role.Prestador]: 'Prestador',
    [Role.Cliente]:   'Cliente',
  };

  return (
    <div className="flex h-screen overflow-hidden bg-background">
      {/* Overlay mobile */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-20 bg-black/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-30 flex w-64 flex-col bg-card border-r border-border transition-transform duration-200',
          'lg:static lg:translate-x-0',
          sidebarOpen ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        {/* Branding */}
        <div className="flex h-16 items-center gap-3 border-b border-border px-6">
          <span className="text-2xl">{brand.emoji}</span>
          <div>
            <p className="text-sm font-semibold leading-none">{brand.title}</p>
            <p className="text-xs text-muted-foreground">{brand.subtitle}</p>
          </div>
        </div>

        {/* Nav */}
        <nav className="flex-1 overflow-y-auto px-3 py-4">
          <ul className="space-y-1">
            {navItems.map(({ href, label, icon: Icon, adminOnly }) => {
              // Itens adminOnly só aparecem para ADMIN
              if (adminOnly && user?.role !== Role.Admin) return null;
              const active = pathname === href || (href !== '/dashboard' && pathname.startsWith(href));
              return (
                <li key={href}>
                  <Link
                    href={href}
                    onClick={() => setSidebarOpen(false)}
                    className={cn(
                      'flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors',
                      active
                        ? 'bg-primary text-primary-foreground'
                        : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    {label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        {/* User footer */}
        <div className="border-t border-border p-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground text-sm font-semibold">
              {initials}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{user?.name}</p>
              <p className="truncate text-xs text-muted-foreground">
                {user?.role ? (roleBadge[user.role] ?? user.role) : ''}
              </p>
            </div>
            <Button variant="ghost" size="icon" onClick={logout} title="Sair">
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </aside>

      {/* Conteúdo principal */}
      <div className="flex flex-1 flex-col overflow-hidden">
        {/* Topbar mobile */}
        <header className="flex h-16 items-center gap-4 border-b border-border bg-card px-4 lg:hidden">
          <Button variant="ghost" size="icon" onClick={() => setSidebarOpen((v) => !v)}>
            {sidebarOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </Button>
          <span className="font-semibold">{brand.title}</span>
        </header>

        <main className="flex-1 overflow-y-auto p-6">
          {/* Banner de conta pendente — visível apenas para PRESTADOR não aprovado */}
          {user?.role === Role.Prestador && user?.isApproved === false && (
            <div className="mb-6 flex items-start gap-3 rounded-lg border border-yellow-200 bg-yellow-50 px-4 py-3 text-sm text-yellow-800 dark:border-yellow-800 dark:bg-yellow-950 dark:text-yellow-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-yellow-600 dark:text-yellow-400" />
              <span>
                <strong>Conta em análise.</strong> Você pode navegar pelo sistema, mas as ações de criação
                e edição estarão disponíveis somente após aprovação pelo administrador.
              </span>
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
