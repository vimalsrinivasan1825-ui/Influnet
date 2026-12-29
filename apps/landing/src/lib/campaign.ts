// The campaign hashtag. It is one word, always written exactly like this.
export const HASHTAG = '#NoDMOnlyInflunet';

const word = HASHTAG.slice(1);

/** Searches for the hashtag, so visitors can see who is posting with it. */
export const HASHTAG_SEARCH = {
  google: `https://www.google.com/search?q=${encodeURIComponent(HASHTAG)}`,
  instagram: `https://www.instagram.com/explore/tags/${word.toLowerCase()}/`,
};
