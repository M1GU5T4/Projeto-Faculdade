'use client';

import { useEffect, useState } from 'react';
import { portalService } from '@/services/api';
import type { Tenant } from '@/types';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Phone, Mail, MapPin, MessageCircle, Building2, RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';

function InfoRow({
  icon: Icon, label, value, href,
}: { icon: React.ElementType; label: string; value: string; href?: string }) {
  const content = (
    <div className="flex items-start gap-3">
      <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
        <Icon className="h-4 w-4" />
      </div>
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="text-sm font-medium break-words">{value}</p>
      </div>
    </div>
  );

  if (href) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className="block hover:opacity-80 transition-opacity">
        {content}
      </a>
    );
  }
  return <div>{content}</div>;
}

export default function MeuPrestadorPage() {
  const [provider, setProvider] = useState<Tenant | null>(null);
  const [loading,  setLoading]  = useState(true);
  const [error,    setError]    = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await portalService.getProvider();
      setProvider(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar dados do prestador.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const displayName = provider?.tradeName ?? provider?.name ?? '';
  const whatsappNumber = provider?.whatsapp?.replace(/\D/g, '');
  const whatsappUrl = whatsappNumber
    ? `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(`Olá ${displayName}, tenho uma dúvida sobre meu projeto.`)}`
    : undefined;

  return (
    <div className="mx-auto max-w-lg space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Meu Prestador</h1>
          <p className="text-sm text-muted-foreground">Dados de contato do seu prestador de serviços</p>
        </div>
        <Button variant="outline" size="sm" onClick={load} disabled={loading}>
          <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
        </Button>
      </div>

      {/* Loading */}
      {loading && (
        <div className="flex h-48 items-center justify-center gap-3">
          <div className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          <span className="text-sm text-muted-foreground">Carregando...</span>
        </div>
      )}

      {/* Erro */}
      {!loading && error && (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
            <Building2 className="h-10 w-10 text-muted-foreground/40" />
            <p className="text-sm text-muted-foreground">{error}</p>
            <Button variant="outline" size="sm" onClick={load}>Tentar novamente</Button>
          </CardContent>
        </Card>
      )}

      {/* Cartão do prestador */}
      {!loading && provider && (
        <>
          <Card>
            <CardHeader className="pb-4 text-center">
              {/* Avatar / Logo */}
              {provider.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={provider.logoUrl}
                  alt={displayName}
                  className="mx-auto mb-3 h-20 w-20 rounded-full object-cover ring-2 ring-border"
                />
              ) : (
                <div className="mx-auto mb-3 flex h-20 w-20 items-center justify-center rounded-full bg-primary/10 text-primary">
                  <Building2 className="h-9 w-9" />
                </div>
              )}

              <CardTitle className="text-xl">{displayName}</CardTitle>
              {provider.tradeName && provider.name !== provider.tradeName && (
                <p className="text-sm text-muted-foreground">{provider.name}</p>
              )}
            </CardHeader>

            <CardContent className="space-y-4">
              {/* Botão WhatsApp — destaque principal */}
              {whatsappUrl && (
                <a href={whatsappUrl} target="_blank" rel="noopener noreferrer">
                  <Button className="w-full gap-2 bg-green-600 hover:bg-green-700 text-white">
                    <MessageCircle className="h-4 w-4" />
                    Falar no WhatsApp
                  </Button>
                </a>
              )}

              {/* Informações de contato */}
              <div className="divide-y divide-border rounded-lg border">
                {provider.phone && (
                  <div className="px-4 py-3">
                    <InfoRow
                      icon={Phone}
                      label="Telefone"
                      value={provider.phone}
                      href={`tel:${provider.phone}`}
                    />
                  </div>
                )}
                {provider.whatsapp && (
                  <div className="px-4 py-3">
                    <InfoRow
                      icon={MessageCircle}
                      label="WhatsApp"
                      value={provider.whatsapp}
                      href={whatsappUrl}
                    />
                  </div>
                )}
                {provider.email && (
                  <div className="px-4 py-3">
                    <InfoRow
                      icon={Mail}
                      label="E-mail"
                      value={provider.email}
                      href={`mailto:${provider.email}`}
                    />
                  </div>
                )}
                {provider.address && (
                  <div className="px-4 py-3">
                    <InfoRow
                      icon={MapPin}
                      label="Endereço"
                      value={provider.address}
                    />
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
