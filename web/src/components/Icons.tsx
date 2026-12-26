// 内联 SVG 图标集（stroke 风格，继承 currentColor）
type P = { size?: number };

function svg(size: number, path: React.ReactNode) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {path}
    </svg>
  );
}

export const IconDashboard = ({ size = 18 }: P) => svg(size, <><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></>);
export const IconDiscover = ({ size = 18 }: P) => svg(size, <><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></>);
export const IconLibrary = ({ size = 18 }: P) => svg(size, <><path d="M4 4h6v16H4z" /><path d="M13 4h3v16h-3z" /><path d="M18.5 5l2 14" /></>);
export const IconDownload = ({ size = 18 }: P) => svg(size, <><path d="M12 4v11" /><path d="M7 11l5 5 5-5" /><path d="M4 20h16" /></>);
export const IconTasks = ({ size = 18 }: P) => svg(size, <><circle cx="12" cy="12" r="8" /><path d="M12 8v4l3 2" /></>);
export const IconProjects = ({ size = 18 }: P) => svg(size, <><path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2z" /></>);
export const IconStar = ({ size = 18 }: P) => svg(size, <path d="M12 3.5l2.6 5.3 5.9.9-4.2 4.1 1 5.8L12 16.9l-5.3 2.7 1-5.8-4.2-4.1 5.9-.9z" />);
export const IconReview = ({ size = 18 }: P) => svg(size, <><path d="M9 4h6a2 2 0 012 2v14l-5-3-5 3V6a2 2 0 012-2z" /><path d="M9.5 9h5M9.5 12.5h3" /></>);
export const IconStats = ({ size = 18 }: P) => svg(size, <><path d="M4 20V10" /><path d="M10 20V4" /><path d="M16 20v-7" /><path d="M22 20H2" /></>);
export const IconSettings = ({ size = 18 }: P) => svg(size, <><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1" /></>);
export const IconSun = ({ size = 18 }: P) => svg(size, <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4" /></>);
export const IconMoon = ({ size = 18 }: P) => svg(size, <path d="M20 14.5A8 8 0 119.5 4 6.5 6.5 0 0020 14.5z" />);
export const IconGrid = ({ size = 18 }: P) => svg(size, <><rect x="4" y="4" width="7" height="7" rx="1" /><rect x="13" y="4" width="7" height="7" rx="1" /><rect x="4" y="13" width="7" height="7" rx="1" /><rect x="13" y="13" width="7" height="7" rx="1" /></>);
export const IconList = ({ size = 18 }: P) => svg(size, <><path d="M8 6h13M8 12h13M8 18h13" /><circle cx="4" cy="6" r="1" /><circle cx="4" cy="12" r="1" /><circle cx="4" cy="18" r="1" /></>);
export const IconPlay = ({ size = 18 }: P) => svg(size, <path d="M7 5l12 7-12 7z" />);
export const IconPause = ({ size = 18 }: P) => svg(size, <><path d="M8 5v14" /><path d="M16 5v14" /></>);
export const IconX = ({ size = 18 }: P) => svg(size, <><path d="M6 6l12 12" /><path d="M18 6L6 18" /></>);
export const IconPlus = ({ size = 18 }: P) => svg(size, <><path d="M12 5v14" /><path d="M5 12h14" /></>);
export const IconTrash = ({ size = 18 }: P) => svg(size, <><path d="M4 7h16" /><path d="M9 7V4h6v3" /><path d="M6 7l1 13h10l1-13" /></>);
export const IconChevronL = ({ size = 18 }: P) => svg(size, <path d="M14 6l-6 6 6 6" />);
export const IconChevronR = ({ size = 18 }: P) => svg(size, <path d="M10 6l6 6-6 6" />);
export const IconCheck = ({ size = 18 }: P) => svg(size, <path d="M5 12l5 5L19 7" />);
export const IconWarn = ({ size = 18 }: P) => svg(size, <><path d="M12 3l10 18H2z" /><path d="M12 10v5" /><circle cx="12" cy="18" r=".5" fill="currentColor" /></>);
