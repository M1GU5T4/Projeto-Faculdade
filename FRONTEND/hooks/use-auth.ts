'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { authService } from '@/services/api';
import { type User, Role } from '@/types';

export interface UseAuthReturn {
  user: User | null;
  loading: boolean;
  authenticated: boolean;
  isAdmin: boolean;
  isPrestador: boolean;
  isCliente: boolean;
  isApproved: boolean;
  logout: () => void;
}

export function useAuth(): UseAuthReturn {
  const router = useRouter();
  const [user, setUser]               = useState<User | null>(null);
  const [loading, setLoading]         = useState(true);
  const [authenticated, setAuthenticated] = useState(false);

  useEffect(() => {
    const token      = authService.getToken();
    const storedUser = authService.getCurrentUser() as User | null;

    const isDemoToken = token === 'demo-token-local' || token === 'demo-session';
    const isJwt       = !!token && token.split('.').length === 3;

    if (!token || (!isDemoToken && !isJwt)) {
      setAuthenticated(false);
      setUser(null);
      setLoading(false);
      router.replace('/login');
      return;
    }

    const resolvedUser: User = storedUser ?? {
      id: 'demo-user',
      name: 'Administrador Demo',
      email: 'admin@admin.com',
      role: Role.Admin,
    };

    setUser(resolvedUser);
    setAuthenticated(true);
    setLoading(false);
  }, [router]);

  const logout = () => {
    authService.logout();
    setAuthenticated(false);
    setUser(null);
    router.replace('/login');
  };

  return {
    user,
    loading,
    authenticated,
    isAdmin:     user?.role === Role.Admin,
    isPrestador: user?.role === Role.Prestador || user?.role === Role.Admin,
    isCliente:   user?.role === Role.Cliente,
    // ADMIN é sempre considerado aprovado; para PRESTADOR/CLIENTE reflete o campo do backend
    isApproved:  user?.role === Role.Admin ? true : (user?.isApproved ?? false),
    logout,
  };
}
