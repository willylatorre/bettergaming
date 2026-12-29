import React, { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { filterOptions } from './select.mjs';

export function SearchSelect({
  label,
  value,
  onChange,
  options = [],
  placeholder = 'Select…',
  searchPlaceholder = 'Search…',
  ariaLabel,
  disabled = false,
  className = '',
}) {
  const id = useId();
  const listId = id + '-list';
  const wrap = useRef(null);
  const trigger = useRef(null);
  const searchInput = useRef(null);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [active, setActive] = useState(0);

  const selected = options.find(option => option.value === value);
  const filtered = filterOptions(options, search);

  useEffect(() => {
    if (!open) return;
    setSearch('');
    const selectedIndex = options.findIndex(option => option.value === value);
    setActive(Math.max(0, selectedIndex));
    const closeOnOutside = event => {
      if (!wrap.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('mousedown', closeOnOutside);
    return () => document.removeEventListener('mousedown', closeOnOutside);
  }, [open]);

  useEffect(() => {
    if (open) searchInput.current?.focus();
  }, [open]);

  useEffect(() => {
    if (active >= filtered.length) setActive(Math.max(0, filtered.length - 1));
  }, [filtered.length, active]);

  function choose(option) {
    if (!option) return;
    onChange?.(option.value);
    setOpen(false);
    trigger.current?.focus();
  }

  function onSearchKeyDown(event) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive(index => Math.min(filtered.length - 1, index + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive(index => Math.max(0, index - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      choose(filtered[active]);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
      trigger.current?.focus();
    }
  }

  return (
    <div className={'search-select ' + className}>
      {label && <label className="search-select-label" htmlFor={id}>{label}</label>}
      <button
        type="button"
        ref={trigger}
        id={id}
        className="search-select-trigger"
        role="combobox"
        aria-label={ariaLabel || (label ? undefined : placeholder)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        disabled={disabled}
        onClick={() => setOpen(open => !open)}
        onKeyDown={event => {
          if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <span className={'search-select-value' + (selected ? '' : ' placeholder')}>
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && (
        <div className="search-select-menu">
          <input
            ref={searchInput}
            type="search"
            className="search-select-search"
            aria-label={'Search ' + (label || ariaLabel || 'options').toLowerCase()}
            placeholder={searchPlaceholder}
            value={search}
            onChange={event => {
              setSearch(event.target.value);
              setActive(0);
            }}
            onKeyDown={onSearchKeyDown}
          />
          <div className="search-select-options" role="listbox" id={listId} aria-label={label || ariaLabel || 'Options'}>
            {filtered.map((option, index) => (
              <button
                type="button"
                role="option"
                aria-selected={option.value === value}
                key={option.value}
                className={
                  'search-select-option' +
                  (index === active ? ' active' : '') +
                  (option.value === value ? ' selected' : '')
                }
                onMouseEnter={() => setActive(index)}
                onClick={() => choose(option)}
              >
                <span className="search-select-option-copy">
                  <strong>{option.label}</strong>
                  {option.description && <small>{option.description}</small>}
                </span>
                {option.value === value && <Check size={15} aria-hidden="true" />}
              </button>
            ))}
            {!filtered.length && <p className="search-select-empty">No matching options.</p>}
          </div>
        </div>
      )}
    </div>
  );
}
