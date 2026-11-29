// Reusable GeoJSON Point definition. Coordinates are [longitude, latitude].
module.exports = (required = true) => ({
  type: { type: String, enum: ['Point'], default: 'Point' },
  coordinates: {
    type: [Number],
    required,
    validate: {
      validator: (v) =>
        Array.isArray(v) && v.length === 2 &&
        v[0] >= -180 && v[0] <= 180 && v[1] >= -90 && v[1] <= 90,
      message: 'coordinates must be [longitude, latitude]',
    },
  },
});
