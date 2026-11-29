// Brand tokens + button class builder shared by Game Centre components.
// Values are taken from the existing site (pink #fc4f7b / #FF4F76, bubble gradient, pill buttons).

export const PINK = '#fc4f7b';
export const BUBBLE = 'linear-gradient(180deg, #EFE3E6 0%, #DF496A 66%, #BF435E 100%)'; // same as the floating bubbles

const base = 'inline-flex items-center justify-center gap-2 rounded-full font-semibold tracking-wide transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-[#fc4f7b] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0E0E0E]';
const sizes = { md: 'py-2.5 px-6 text-[15px]', lg: 'py-3.5 px-9 text-[17px] lg:text-[18px]', sm: 'py-1.5 px-4 text-[13px]' };
const variants = {
  primary: 'bg-[#fc4f7b] text-white hover:shadow-[0_0_7px_#FF4F76] hover:opacity-90',
  outline: 'border border-[#fc4f7b] text-white hover:shadow-[0_0_8px_#FF4F76] bg-transparent',
  ghost: 'text-[#BBBABA] hover:text-white',
};
export const btn = (variant = 'primary', size = 'md', extra = '') => `${base} ${sizes[size]} ${variants[variant]} ${extra}`;

