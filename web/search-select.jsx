import React from 'react';
import { Check, ChevronDown } from 'lucide-react';
import {
  Select, SelectLabel, SelectTrigger, SelectValue, SelectContent,
  SelectInput, SelectList, SelectItem, SelectItemIndicator, SelectEmpty,
} from '@ui-sdk/react/select';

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
  const items = options.map(option => ({
    value: option.value,
    label: option.label,
    keywords: [option.value, option.description].filter(Boolean),
  }));

  return (
    <div className={'search-select ' + className}>
      <Select
        items={items}
        value={options.some(option => option.value === value) ? value : null}
        onValueChange={next => onChange?.(next ?? '')}
        placeholder={placeholder}
        disabled={disabled}
      >
        {label && <SelectLabel className="search-select-label">{label}</SelectLabel>}
        <SelectTrigger className="search-select-trigger" aria-label={ariaLabel || (label ? undefined : placeholder)}>
          <SelectValue className="search-select-value" />
          <ChevronDown size={16} aria-hidden="true" />
        </SelectTrigger>
        <SelectContent className="search-select-menu" side="bottom" align="start" sideOffset={6} collisionPadding={12} alignItemWithTrigger={false}>
          <SelectInput
            className="search-select-search"
            aria-label={'Search ' + (label || ariaLabel || 'options').toLowerCase()}
            placeholder={searchPlaceholder}
          />
          <SelectEmpty className="search-select-empty">No matching options.</SelectEmpty>
          <SelectList className="search-select-options">
            {options.map(option => (
              <SelectItem key={option.value} value={option.value} label={option.label} className="search-select-option">
                <span className="search-select-option-copy">
                  <strong>{option.label}</strong>
                  {option.description && <small>{option.description}</small>}
                </span>
                <SelectItemIndicator className="search-select-indicator"><Check size={15} aria-hidden="true" /></SelectItemIndicator>
              </SelectItem>
            ))}
          </SelectList>
        </SelectContent>
      </Select>
    </div>
  );
}
