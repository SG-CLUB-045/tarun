const validator = require('validator');
const { VALID_ROLES } = require('./auth');

const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&.#^_\-+=[\]{}|\\:'",<>/()])[A-Za-z\d@$!%*?&.#^_\-+=[\]{}|\\:'",<>/()]{8,}$/;

function validateRegisterBody(body) {
  const errors = [];
  if (!body || typeof body !== 'object') {
    return { valid: false, errors: ['Request body must be a JSON object'] };
  }

  const { email, fullName, password, role, classId } = body;

  if (!email || typeof email !== 'string') {
    errors.push('email is required and must be a string');
  } else if (!validator.isEmail(email.trim())) {
    errors.push('email must be a well-formed email address');
  }

  if (!fullName || typeof fullName !== 'string') {
    errors.push('fullName is required and must be a string');
  } else if (fullName.trim().length === 0) {
    errors.push('fullName cannot be empty');
  }

  if (!password || typeof password !== 'string') {
    errors.push('password is required and must be a string');
  } else {
    if (password.length < PASSWORD_MIN_LENGTH) {
      errors.push(`password must be at least ${PASSWORD_MIN_LENGTH} characters`);
    }
    if (!PASSWORD_REGEX.test(password)) {
      errors.push('password must contain at least one uppercase letter, one lowercase letter, one number, and one special character');
    }
  }

  if (!role || typeof role !== 'string') {
    errors.push('role is required and must be a string');
  } else if (!VALID_ROLES.includes(role.toLowerCase())) {
    errors.push(`role must be one of: ${VALID_ROLES.join(', ')}`);
  }

  const normalizedRole = role ? role.toLowerCase() : null;
  if (normalizedRole === 'student') {
    if (classId === undefined || classId === null || classId === '') {
      errors.push('classId is required when role is student');
    } else if (!Number.isInteger(Number(classId)) || Number(classId) < 1) {
      errors.push('classId must be a positive integer when role is student');
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    normalized: {
      email: email ? email.trim().toLowerCase() : '',
      fullName: fullName ? fullName.trim() : '',
      password,
      role: normalizedRole,
      classId: normalizedRole === 'student' && classId != null ? Number(classId) : null,
    },
  };
}

module.exports = { validateRegisterBody };
