import { clsx, type ClassValue } from "clsx";

export const cn = (...classes: ClassValue[]): string => clsx(classes);

export const formatNumber = (value: number, decimals = 0): string =>
  new Intl.NumberFormat("pt-BR", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(value);
