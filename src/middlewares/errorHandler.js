/* eslint-disable no-unused-vars */

/** 404 handler for unmatched routes. */
function notFound(req, res, next) {
  res.status(404).json({ message: 'Resource not found' });
}

/** Centralized error handler. Must keep 4 args for Express to recognize it. */
function errorHandler(err, req, res, next) {
  console.error(err);
  const status = err.status || 500;
  res.status(status).json({
    message: err.message || 'Internal server error',
  });
}

module.exports = { notFound, errorHandler };
