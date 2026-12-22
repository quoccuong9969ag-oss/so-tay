import type { CSSProperties } from 'react';
import type { Category } from '../../data/types';

export function CategoryIcon({ category }: { category: Category | undefined }) {
  const style = { '--color': category?.color ?? '#57534e' } as CSSProperties;
  return (
    <span className="icon" style={style} aria-hidden="true">
      {category?.icon ?? '❔'}
    </span>
  );
}
