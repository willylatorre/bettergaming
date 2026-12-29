export function filterOptions(options, search = '') {
  const needle = String(search || '').trim().toLowerCase();
  if (!needle) return options;
  return options.filter(option =>
    [option?.label, option?.description, option?.value]
      .some(value => String(value ?? '').toLowerCase().includes(needle))
  );
}
