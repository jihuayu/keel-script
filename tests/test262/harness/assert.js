// Test262 assertion helpers, trimmed to the surface used by this corpus.

function assert(mustBeTrue, message) {
  if (mustBeTrue === true) {
    return;
  }
  if (message === undefined) {
    message = "Expected true but got " + String(mustBeTrue);
  }
  throw new Test262Error(message);
}

assert._isSameValue = function(a, b) {
  if (a === b) {
    return a !== 0 || 1 / a === 1 / b;
  }
  return a !== a && b !== b;
};

assert.sameValue = function(actual, expected, message) {
  if (assert._isSameValue(actual, expected)) {
    return;
  }
  if (message === undefined) {
    message = "";
  } else {
    message += " ";
  }
  message += "Expected SameValue(" + String(actual) + ", " + String(expected) + ") to be true";
  throw new Test262Error(message);
};

assert.notSameValue = function(actual, unexpected, message) {
  if (!assert._isSameValue(actual, unexpected)) {
    return;
  }
  if (message === undefined) {
    message = "";
  } else {
    message += " ";
  }
  message += "Expected SameValue(" + String(actual) + ", " + String(unexpected) + ") to be false";
  throw new Test262Error(message);
};

assert.throws = function(expectedError, callback, message) {
  if (typeof callback !== "function") {
    throw new Test262Error("assert.throws requires a function");
  }
  try {
    callback();
  } catch (thrown) {
    if (typeof expectedError === "function") {
      if (thrown instanceof expectedError) {
        return;
      }
      throw new Test262Error("Expected " + expectedError.name + " but got " + String(thrown));
    }
    if (typeof expectedError === "string") {
      if (String(thrown).indexOf(expectedError) !== -1) {
        return;
      }
      throw new Test262Error("Expected error containing '" + expectedError + "' but got " + String(thrown));
    }
    if (expectedError && typeof expectedError === "object") {
      var nameMatches = expectedError.name === undefined || thrown.name === expectedError.name;
      var messageMatches = expectedError.message === undefined || thrown.message === expectedError.message;
      if (nameMatches && messageMatches) {
        return;
      }
    }
    throw new Test262Error("Unexpected error: " + String(thrown));
  }
  var suffix = message === undefined ? "" : " " + message;
  throw new Test262Error("Expected an exception to be thrown." + suffix);
};

assert.compareArray = function(actual, expected, message) {
  if (!Array.isArray(actual) || !Array.isArray(expected)) {
    throw new Test262Error("assert.compareArray requires two arrays");
  }
  if (actual.length !== expected.length) {
    throw new Test262Error("Array lengths differ: " + actual.length + " !== " + expected.length);
  }
  for (var index = 0; index < actual.length; index++) {
    if (!assert._isSameValue(actual[index], expected[index])) {
      throw new Test262Error("Array element " + index + " differs: " +
        String(actual[index]) + " !== " + String(expected[index]));
    }
  }
};
