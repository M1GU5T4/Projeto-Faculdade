'use client';

import { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { inviteService } from '@/services/api';
import type { InviteValidation } from '@/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

type PageState = 'loading' | 'invalid' | 'expired' | 'form' | 'activating' | 'done' | 'error';

export default function AtivarContaPage() {
  const router       = useRouter();
  const searchParams = useSearchParams();
  const token        = searchParams.get('token') ?? '';

  const [pageState, setPageState] = useState<PageState>('loading');
  const [invite, setInvite]       = useState<InviteValidation | null>(null);
  const [password, setPassword]   = useState('');
  const [confirm, setConfirm]     = useState('');
  const [showPwd, setShowPwd]     = useState(false);
  const [fieldError, setFieldError] = useState('');
  const [errorMsg, setErrorMsg]   = useState('');

  // ── Valida o token ao montar ──────────────────────────────────────────────
  useEffect(() => {
    if (!token) { setPageState('invalid'); return; }

    inviteService
      .validate(token)
      .then((data: InviteValidation) => { setInvite(data); setPageState('form'); })
      .catch((err: Error) => {
        const msg = err.message ?? '';
        setErrorMsg(msg);
        setPageState(msg.toLowerCase().includes('expirou') ? 'expired' : 'invalid');
      });
  }, [token]);

  // ── Submissão ─────────────────────────────────────────────────────────────
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFieldError('');

    if (password.length < 6) { setFieldError('A senha deve ter pelo menos 6 caracteres.'); return; }
    if (password !== confirm) { setFieldError('As senhas não coincidem.'); return; }

    setPageState('activating');
    try {
      await inviteService.activate(token, password, confirm);
      setPageState('done');
      // Redireciona para o portal após 1,5s
      setTimeout(() => router.replace('/projetos'), 1500);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao ativar conta.');
      setPageState('error');
    }
  };

  // ── Renders ───────────────────────────────────────────────────────────────

  if (pageState === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  if (pageState === 'invalid' || pageState === 'expired') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-4">
        <Card className="w-full max-w-md text-center">
          <CardHeader>
            <div className="mx-auto mb-3 text-4xl">{pageState === 'expired' ? '⏰' : '❌'}</div>
            <CardTitle>{pageState === 'expired' ? 'Link expirado' : 'Link inválido'}</CardTitle>
            <CardDescription>
              {pageState === 'expired'
                ? 'Este link de convite expirou. Solicite um novo ao seu prestador.'
                : errorMsg || 'Este link de convite não é válido ou já foi utilizado.'}
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  if (pageState === 'done') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-4">
        <Card className="w-full max-w-md text-center">
          <CardHeader>
            <div className="mx-auto mb-3 text-4xl">🎉</div>
            <CardTitle>Conta ativada!</CardTitle>
            <CardDescription>Redirecionando para o seu portal...</CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  if (pageState === 'error') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-4">
        <Card className="w-full max-w-md text-center">
          <CardHeader>
            <div className="mx-auto mb-3 text-4xl">⚠️</div>
            <CardTitle>Erro ao ativar conta</CardTitle>
            <CardDescription>{errorMsg}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button variant="outline" onClick={() => setPageState('form')}>Tentar novamente</Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  // ── Formulário principal ──────────────────────────────────────────────────
  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          {/* Logo do prestador (se disponível) */}
          {invite?.tenantLogoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={invite.tenantLogoUrl}
              alt={invite.tenantName}
              className="mx-auto mb-3 h-14 w-14 rounded-full object-cover"
            />
          ) : (
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-primary/10 text-2xl">
              🏢
            </div>
          )}

          <CardTitle className="text-xl">
            Bem-vindo ao Portal de {invite?.tenantName ?? 'seu prestador'}
          </CardTitle>
          <CardDescription>
            Olá, <strong>{invite?.clientName}</strong>! Defina sua senha para acessar seus projetos.
          </CardDescription>
        </CardHeader>

        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* E-mail (somente leitura) */}
            <div className="space-y-1.5">
              <Label htmlFor="email">E-mail</Label>
              <Input
                id="email"
                type="email"
                value={invite?.email ?? ''}
                disabled
                className="bg-muted"
              />
            </div>

            {/* Senha */}
            <div className="space-y-1.5">
              <Label htmlFor="password">Nova senha</Label>
              <div className="relative">
                <Input
                  id="password"
                  type={showPwd ? 'text' : 'password'}
                  placeholder="Mínimo 6 caracteres"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground hover:text-foreground"
                >
                  {showPwd ? 'Ocultar' : 'Mostrar'}
                </button>
              </div>
            </div>

            {/* Confirmar senha */}
            <div className="space-y-1.5">
              <Label htmlFor="confirm">Confirmar senha</Label>
              <Input
                id="confirm"
                type={showPwd ? 'text' : 'password'}
                placeholder="Repita a senha"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                required
              />
            </div>

            {fieldError && (
              <p className="rounded-md border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {fieldError}
              </p>
            )}

            <Button
              type="submit"
              className="w-full"
              disabled={pageState === 'activating'}
            >
              {pageState === 'activating' ? 'Ativando...' : 'Ativar minha conta e acessar'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
