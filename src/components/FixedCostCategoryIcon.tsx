import React from 'react';
import {
  Droplets,
  Flame,
  Home,
  Receipt,
  Sparkles,
  Trash2,
  Wifi,
  Zap,
} from 'lucide-react';
import type { FixedCostCategory } from '../lib/financeEngine';

interface FixedCostCategoryIconProps {
  category: FixedCostCategory;
  className?: string;
}

export const FixedCostCategoryIcon: React.FC<FixedCostCategoryIconProps> = ({
  category,
  className = 'w-5 h-5',
}) => {
  switch (category) {
    case 'rent':
      return <Home className={className} />;
    case 'gas':
      return <Flame className={className} />;
    case 'electricity':
      return <Zap className={className} />;
    case 'wifi':
      return <Wifi className={className} />;
    case 'bua':
      return <Sparkles className={className} />;
    case 'water':
      return <Droplets className={className} />;
    case 'garbage':
      return <Trash2 className={className} />;
    case 'other':
    default:
      return <Receipt className={className} />;
  }
};
