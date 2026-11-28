// Test262 standalone harness support.

function Test262Error(message) {
  this.message = message || "";
}

Test262Error.prototype.name = "Test262Error";
Test262Error.prototype.toString = function() {
  return "Test262Error: " + this.message;
};

Test262Error.thrower = function(message) {
  throw new Test262Error(message);
};

function $ERROR(message) {
  throw new Test262Error(message);
}

function $DONOTEVALUATE() {
  throw new Test262Error("This statement should not be evaluated.");
}
