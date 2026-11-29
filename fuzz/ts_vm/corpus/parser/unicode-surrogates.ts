const escapedLoneSurrogates = "\uD800\uDFFF";
const astral = "😀";
const combining = "e\u0301";
const template = `head:${escapedLoneSurrogates}:${astral}:${combining}`;
[escapedLoneSurrogates.length, astral.length, combining.length, template.length].join(",");
