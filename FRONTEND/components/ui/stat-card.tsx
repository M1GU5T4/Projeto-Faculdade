import { cn } from '@/lib/utils';
import { Card, CardContent } from '@/components/ui/card';

type Variant = 'default' | 'success' | 'warning' | 'danger' | 'info';

const ICON_CLASS: Record<Variant, string> = {
  default: 'bg-primary/10 text-primary',
  success: 'bg-green-100 text-green-600 dark:bg-green-900/30 dark:text-green-400',
  warning: 'bg-yellow-100 text-yellow-600 dark:bg-yellow-900/30 dark:text-yellow-400',
  danger:  'bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400',
  info:    'bg-blue-100 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400',
};

interface StatCardProps {
  label: string;
  value: string;
  icon: React.ElementType;
  variant?: Variant;
  /** Tamanho compacto (padding menor, fonte menor) */
  compact?: boolean;
  className?: string;
}

/**
 * Card de métrica reutilizável.
 * Uso:
 *   <StatCard label="Clientes" value="42" icon={Users} />
 *   <StatCard label="Atrasados" value="3" icon={AlertTriangle} variant="danger" />
 */
export function StatCard({ label, value, icon: Icon, variant = 'default', compact = false, className }: StatCardProps) {
  return (
    <Card className={className}>
      <CardContent className={cn('flex items-start justify-between gap-2', compact ? 'p-4' : 'p-5')}>
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
          <p className={cn('mt-1 font-bold', compact ? 'text-lg' : 'text-2xl')}>{value}</p>
        </div>
        <div className={cn('flex shrink-0 items-center justify-center rounded-lg', compact ? 'h-9 w-9' : 'h-10 w-10', ICON_CLASS[variant])}>
          <Icon className={cn('shrink-0', compact ? 'h-4 w-4' : 'h-5 w-5')} />
        </div>
      </CardContent>
    </Card>
  );
}
