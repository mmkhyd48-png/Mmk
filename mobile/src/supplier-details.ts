const labels: Readonly<Record<string, string>> = Object.freeze({
  name: 'pName',
  'product name': 'pName',
  brand: 'pBrand',
  manufacturer: 'pBrand',
  category: 'pCategory',
  model: 'pCode',
  'model number': 'pCode',
  'model no': 'pCode',
  sku: 'pCode',
  features: 'pFeatures',
  specifications: 'pFeatures',
  specs: 'pFeatures',
  description: 'pDescription',
});

export function readSupplierDetails(source: string): Map<string, string> {
  const fields = new Map<string, string>();
  let readingFeatures = false;
  for (const line of source.split(/\r?\n/)) {
    const entry = /^\s*([a-z][a-z .]{1,28}):\s*(.*)$/i.exec(line);
    if (entry) {
      const label = entry[1].trim().replace(/\.$/, '').toLowerCase();
      const field = Object.hasOwn(labels, label) ? labels[label] : undefined;
      readingFeatures = field === 'pFeatures';
      const value = entry[2].trim();
      if (field && value) fields.set(field, value);
    } else if (readingFeatures) {
      const bullet = /^\s*[-*•]\s+(.+)$/.exec(line);
      if (bullet) fields.set('pFeatures', [fields.get('pFeatures'), bullet[1].trim()].filter(Boolean).join('\n'));
    }
  }
  return fields;
}
