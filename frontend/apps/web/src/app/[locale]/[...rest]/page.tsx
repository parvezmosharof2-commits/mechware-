import { notFound } from 'next/navigation';

/** Unknown addresses under a language reach this page, so the branded not-found page of the locale layout answers them (404). */
export default function UnknownPage() {
  notFound();
}
