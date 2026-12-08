const blankImage = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

export const loginArtwork = {
  mountains: {
    src: '/assets/ink/login-mountains-v1-1672w.webp',
    srcSet:
      '/assets/ink/login-mountains-v1-840w.webp 840w, /assets/ink/login-mountains-v1-1672w.webp 1672w',
    sizes: '100vw',
  },
  bamboo: {
    src: '/assets/ink/login-bamboo-v2-768w.webp',
    srcSet:
      '/assets/ink/login-bamboo-v2-384w.webp 384w, /assets/ink/login-bamboo-v2-768w.webp 768w',
  },
  studies: {
    src: '/assets/ink/login-studies-v3-1679w.webp',
    srcSet:
      '/assets/ink/login-studies-v3-900w.webp 900w, /assets/ink/login-studies-v3-1679w.webp 1679w',
  },
  cloud: '/assets/ink/login-cloud-v2.webp',
  plum: '/assets/ink/login-plum-v2-800w.webp',
};

export function DesktopLoginArt({ className, maxMobileWidth, src }) {
  return (
    <picture>
      <source media={`(max-width: ${maxMobileWidth}px)`} srcSet={blankImage} />
      <img className={className} src={src} decoding="async" alt="" />
    </picture>
  );
}
