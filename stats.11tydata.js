// The page only exists once a GoatCounter code is set in the CMS
module.exports = {
  permalink: data => (data.settings.goatcounter_code ? '/stats/index.html' : false)
};
