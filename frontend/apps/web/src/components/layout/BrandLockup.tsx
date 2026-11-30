import Image from 'next/image';

/** The letterhead lockup from the owner's invoice pad: MW logo + "MECHWARE" and the tagline in Times New Roman Bold. */
export function BrandLockup({ size = 'md', priority = false }: { size?: 'md' | 'lg'; priority?: boolean }) {
  const lg = size === 'lg';
  return (
    <span className="flex items-center gap-2">
      <Image src="/brand/mechware-logo.svg" alt="" width={lg ? 76 : 82} height={lg ? 48 : 52} unoptimized priority={priority} className={lg ? 'h-12 w-auto' : 'h-[52px] w-auto'} />
      <span className="flex flex-col leading-none" style={{ fontFamily: '"Times New Roman", Times, serif' }}>
        <span className="font-bold tracking-[0.08em] text-xl text-[#0B2545]">MECHWARE</span>
        <span aria-hidden="true" className={`mt-1 whitespace-nowrap font-bold uppercase tracking-[0.14em] text-[#1F6F78] ${lg ? 'text-[9px]' : 'hidden text-[9px] sm:block'}`}>Your gateway to Industry 4.0</span>
      </span>
    </span>
  );
}
