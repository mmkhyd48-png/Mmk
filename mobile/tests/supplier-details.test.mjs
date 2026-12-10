import assert from 'node:assert/strict';
import test from 'node:test';
import { readSupplierDetails } from '../src/supplier-details.ts';

test('supplier details populate only recognised product fields', () => {
  const fields = readSupplierDetails([
    'Product name: 12-inch desk fan',
    ' Brand: MMK',
    'Category: Fans',
    'Model no.: DF12',
    'Specifications:',
    '• Three speed settings',
    '- Adjustable tilt',
    'Price: 1000',
    'Stock: 20',
    'Published: yes',
    'constructor: ignored',
    'Description: 12-inch desk fan with adjustable tilt.',
  ].join('\r\n'));
  assert.deepEqual(Object.fromEntries(fields), {
    pName: '12-inch desk fan',
    pBrand: 'MMK',
    pCategory: 'Fans',
    pCode: 'DF12',
    pFeatures: 'Three speed settings\nAdjustable tilt',
    pDescription: '12-inch desk fan with adjustable tilt.',
  });
});
