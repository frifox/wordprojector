import { t } from '../i18n';

/** Marks a schedule item whose song, slide show and so on is no longer in the database. */
export default function MissingMark() {
  const text = t('This item is no longer in the database');
  return (
    <span className="missing-mark" role="img" title={text} aria-label={text}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 9v4" /><path d="M10.4 3.9l-8 13.6a1.9 1.9 0 0 0 1.6 2.9h16a1.9 1.9 0 0 0 1.6 -2.9l-8 -13.6a1.9 1.9 0 0 0 -3.2 0z" /><path d="M12 16.5v.01" /></svg>
    </span>
  );
}
