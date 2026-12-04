import Image from 'next/image';

/** The letterhead lockup from the owner's invoice pad: MW logo + "MECHWARE" and the tagline in Times New Roman Bold. */
export function BrandLockup({ size = 'md', priority = false }: { size?: 'md' | 'lg' | 'text'; priority?: boolean }) {
  const lg = size === 'lg';
  // The header shows the name only; the footer keeps the logo and the tagline.
  if (size === 'text') {
    // In the glass header the name turns white while a dark block is behind it (HeaderTone sets data-tone on the header).
    return (
      <span data-brand-mark className="whitespace-nowrap font-bold tracking-[0.04em] text-[#0B2545] text-[15px] min-[350px]:text-base min-[380px]:text-lg min-[380px]:tracking-[0.08em] transition-colors duration-200 sm:text-xl group-data-[tone=dark]/hdr:text-white" style={{ fontFamily: '"Times New Roman", Times, serif' }}>
        MECHWARE
      </span>
    );
  }
  return (
    <span className="flex items-center gap-2">
      <Image src="/brand/mechware-logo.svg" alt="" width={lg ? 76 : 63} height={lg ? 48 : 40} unoptimized priority={priority} className={lg ? 'h-12 w-auto' : 'h-10 w-auto'} />
      <span className="flex flex-col leading-none" style={{ fontFamily: '"Times New Roman", Times, serif' }}>
        <span className={`font-bold tracking-[0.08em] text-[#0B2545] ${lg ? 'text-xl' : 'text-lg'}`}>MECHWARE</span>
        <span aria-hidden="true" className={`mt-0.5 whitespace-nowrap font-bold uppercase tracking-[0.14em] text-[#1F6F78] ${lg ? 'text-[9px]' : 'hidden text-[8px] sm:block'}`}>Your gateway to Industry 4.0</span>
      </span>
    </span>
  );
}
