import type { HeroTextRow } from '@mechware/api-client';

/**
 * The texts the public company profile hero shows when none is saved (copied from the web app's messages, CompanyProfile.hero;
 * the console does not import web messages). Shown as the placeholder and the "Leave empty to keep" help. If the web texts
 * change, change them here too.
 */
export const HERO_DEFAULTS: Record<'en' | 'bn', Record<HeroTextRow, string>> = {
  en: {
    eyebrow: "Industrial automation · Dhaka, Bangladesh · Since 2024",
    tagline: "Your gateway to Industry 4.0",
    lead: "We design, program and commission the automation that keeps factories in Bangladesh running — from a single sensor to a complete production line.",
    ctaProjects: "See our projects",
    ctaContact: "Talk to us"
  },
  bn: {
    eyebrow: "ইন্ডাস্ট্রিয়াল অটোমেশন · ঢাকা, বাংলাদেশ · ২০২৪ থেকে",
    tagline: "ইন্ডাস্ট্রি ৪.০-এর পথে আপনার সঙ্গী",
    lead: "একটি সেন্সর থেকে পুরো প্রোডাকশন লাইন পর্যন্ত — বাংলাদেশের কারখানা সচল রাখার অটোমেশন আমরা ডিজাইন করি, প্রোগ্রাম করি এবং চালু করে দিই।",
    ctaProjects: "আমাদের প্রজেক্ট দেখুন",
    ctaContact: "কথা বলুন"
  }
};
