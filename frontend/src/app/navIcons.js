/** Lucide icon lookup for nav keys (explicit imports keep the bundle tree-shaken). */
import {
  Activity, BadgeCheck, Bot, Boxes, CalendarCheck, ChartColumn, ClipboardList, Factory, Handshake, House,
  IndianRupee, LayoutDashboard, Package, Settings, ShieldCheck, ShoppingBag, Sparkles, Truck, UserCog, Users,
  UsersRound, Wallet, Circle,
} from 'lucide-react';
import { NAV_META } from './navConfig.js';

const ICONS = {
  Activity, BadgeCheck, Bot, Boxes, CalendarCheck, ChartColumn, ClipboardList, Factory, Handshake, House,
  IndianRupee, LayoutDashboard, Package, Settings, ShieldCheck, ShoppingBag, Sparkles, Truck, UserCog, Users,
  UsersRound, Wallet,
};

/** @param {string} key nav item key */
export function navIcon(key) {
  return ICONS[NAV_META[key]?.icon] ?? Circle;
}
