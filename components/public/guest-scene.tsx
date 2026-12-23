import './guest-shell.css';
import Image from 'next/image';
import type { ReactNode } from 'react';
import styles from './guest.module.css';

export default function GuestScene({ image, children }: { image: string; children: ReactNode }) {
  return (
    <div className={styles.page} data-guest-scene>
      <div className={styles.backdrop} aria-hidden="true">
        <Image src={`/images/${image}`} alt="" fill sizes="100vw" priority />
      </div>
      <div className={styles.content}>{children}</div>
    </div>
  );
}
