'use strict';

const DEFAULT_OPTIONS = Object.freeze({
  texture: true,
  pressure: true,
  gridStep: 62,
});

function resolveOptions(input = {}) {
  const options = { ...DEFAULT_OPTIONS, ...input };
  if (typeof options.texture !== 'boolean') {
    throw new TypeError('texture must be a boolean');
  }
  if (typeof options.pressure !== 'boolean') {
    throw new TypeError('pressure must be a boolean');
  }
  if (
    typeof options.gridStep !== 'number' ||
    !Number.isFinite(options.gridStep) ||
    options.gridStep <= 0
  ) {
    throw new TypeError('gridStep must be a positive number');
  }
  return {
    texture: options.texture,
    pressure: options.pressure,
    gridStep: options.gridStep,
  };
}

module.exports = { DEFAULT_OPTIONS, resolveOptions };
