import React from 'react';
import { X } from 'lucide-react';
import { STATES_BY_NATION, WORLD_LANGUAGES, WORLD_NATIONS } from '../data/geoAndLanguages';

interface GeoLanguageFieldsProps {
  nation: string;
  state: string;
  languages: string;
  required?: boolean;
  onChangeNation: (val: string) => void;
  onChangeState: (val: string) => void;
  onChangeLanguages: (val: string) => void;
}

export const GeoLanguageFields: React.FC<GeoLanguageFieldsProps> = ({
  nation,
  state,
  languages,
  required,
  onChangeNation,
  onChangeState,
  onChangeLanguages,
}) => {
  const star = required ? ' *' : '';
  const stateOptions = STATES_BY_NATION[nation] ?? [];
  const selectedLangs = languages
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const availableLangs = WORLD_LANGUAGES.filter((l) => !selectedLangs.includes(l));

  const addLang = (lang: string) => {
    if (!lang || selectedLangs.includes(lang)) return;
    onChangeLanguages([...selectedLangs, lang].join(', '));
  };

  const removeLang = (lang: string) => {
    onChangeLanguages(selectedLangs.filter((l) => l !== lang).join(', '));
  };

  return (
    <>
      <div>
        <label className="field-label">Nation{star}</label>
        <select
          className="input"
          value={WORLD_NATIONS.includes(nation) ? nation : ''}
          onChange={(e) => {
            const nextNation = e.target.value;
            onChangeNation(nextNation);
            const nextStates = STATES_BY_NATION[nextNation] ?? [];
            if (nextStates.length > 0 && !nextStates.includes(state)) {
              onChangeState('');
            }
          }}
        >
          <option value="">Select Nation...</option>
          {WORLD_NATIONS.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className="field-label">State / Region{star}</label>
        {stateOptions.length > 0 ? (
          <select
            className="input"
            value={stateOptions.includes(state) ? state : state ? '__custom__' : ''}
            onChange={(e) => {
              if (e.target.value !== '__custom__') {
                onChangeState(e.target.value);
              }
            }}
          >
            <option value="">Select State / Region...</option>
            {stateOptions.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
            {state && !stateOptions.includes(state) && (
              <option value="__custom__">{state}</option>
            )}
          </select>
        ) : (
          <input
            className="input"
            value={state}
            onChange={(e) => onChangeState(e.target.value)}
            placeholder={nation ? `State / Region in ${nation}` : 'Select a Nation first or enter region'}
          />
        )}
      </div>

      <div style={{ gridColumn: '1 / -1' }}>
        <label className="field-label">Languages{star}</label>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: selectedLangs.length ? 8 : 0 }}>
          {selectedLangs.map((lang) => (
            <span
              key={lang}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '4px 10px',
                borderRadius: 999,
                fontSize: 12.5,
                fontWeight: 600,
                background: 'var(--bg-muted, #f1f5f9)',
                border: '1px solid var(--border)',
              }}
            >
              {lang}
              <button
                type="button"
                aria-label={`Remove ${lang}`}
                onClick={() => removeLang(lang)}
                style={{
                  border: 'none',
                  background: 'transparent',
                  padding: 0,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  color: 'var(--text-muted)',
                }}
              >
                <X size={12} />
              </button>
            </span>
          ))}
        </div>
        <select
          className="input"
          value=""
          onChange={(e) => {
            if (e.target.value) addLang(e.target.value);
          }}
        >
          <option value="">
            {selectedLangs.length ? 'Add another language...' : 'Select Languages...'}
          </option>
          {availableLangs.map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </select>
      </div>
    </>
  );
};
