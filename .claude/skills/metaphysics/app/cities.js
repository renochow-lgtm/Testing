/* Birthplace lookup: IANA time zone and longitude (east positive) for true solar time. */
;(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.MetaCities = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  var rows = [
    ['Singapore', 'Singapore', 'Asia/Singapore', 103.82],
    ['Kuala Lumpur', 'Malaysia', 'Asia/Kuala_Lumpur', 101.69], ['Penang', 'Malaysia', 'Asia/Kuala_Lumpur', 100.33],
    ['Johor Bahru', 'Malaysia', 'Asia/Kuala_Lumpur', 103.76], ['Ipoh', 'Malaysia', 'Asia/Kuala_Lumpur', 101.08],
    ['Malacca', 'Malaysia', 'Asia/Kuala_Lumpur', 102.25], ['Kuching', 'Malaysia', 'Asia/Kuching', 110.35],
    ['Kota Kinabalu', 'Malaysia', 'Asia/Kuching', 116.07],
    ['Jakarta', 'Indonesia', 'Asia/Jakarta', 106.85], ['Surabaya', 'Indonesia', 'Asia/Jakarta', 112.75],
    ['Medan', 'Indonesia', 'Asia/Jakarta', 98.67], ['Bandung', 'Indonesia', 'Asia/Jakarta', 107.61],
    ['Denpasar', 'Indonesia', 'Asia/Makassar', 115.22],
    ['Bangkok', 'Thailand', 'Asia/Bangkok', 100.50], ['Chiang Mai', 'Thailand', 'Asia/Bangkok', 98.99],
    ['Manila', 'Philippines', 'Asia/Manila', 120.98], ['Cebu', 'Philippines', 'Asia/Manila', 123.89],
    ['Ho Chi Minh City', 'Vietnam', 'Asia/Ho_Chi_Minh', 106.63], ['Hanoi', 'Vietnam', 'Asia/Bangkok', 105.85],
    ['Phnom Penh', 'Cambodia', 'Asia/Phnom_Penh', 104.92], ['Yangon', 'Myanmar', 'Asia/Yangon', 96.16],
    ['Bandar Seri Begawan', 'Brunei', 'Asia/Brunei', 114.94],
    ['Hong Kong', 'China', 'Asia/Hong_Kong', 114.17], ['Macau', 'China', 'Asia/Macau', 113.54],
    ['Taipei', 'Taiwan', 'Asia/Taipei', 121.56], ['Kaohsiung', 'Taiwan', 'Asia/Taipei', 120.31],
    ['Beijing', 'China', 'Asia/Shanghai', 116.41], ['Shanghai', 'China', 'Asia/Shanghai', 121.47],
    ['Guangzhou', 'China', 'Asia/Shanghai', 113.26], ['Shenzhen', 'China', 'Asia/Shanghai', 114.06],
    ['Chengdu', 'China', 'Asia/Shanghai', 104.07], ['Chongqing', 'China', 'Asia/Shanghai', 106.55],
    ['Hangzhou', 'China', 'Asia/Shanghai', 120.16], ['Nanjing', 'China', 'Asia/Shanghai', 118.80],
    ['Wuhan', 'China', 'Asia/Shanghai', 114.31], ['Xi\'an', 'China', 'Asia/Shanghai', 108.94],
    ['Xiamen', 'China', 'Asia/Shanghai', 118.09], ['Fuzhou', 'China', 'Asia/Shanghai', 119.30],
    ['Tianjin', 'China', 'Asia/Shanghai', 117.20], ['Kunming', 'China', 'Asia/Shanghai', 102.83],
    ['Shantou', 'China', 'Asia/Shanghai', 116.68], ['Haikou', 'China', 'Asia/Shanghai', 110.33],
    ['Tokyo', 'Japan', 'Asia/Tokyo', 139.69], ['Osaka', 'Japan', 'Asia/Tokyo', 135.50],
    ['Seoul', 'South Korea', 'Asia/Seoul', 126.98], ['Busan', 'South Korea', 'Asia/Seoul', 129.08],
    ['Mumbai', 'India', 'Asia/Kolkata', 72.88], ['Delhi', 'India', 'Asia/Kolkata', 77.21],
    ['Bengaluru', 'India', 'Asia/Kolkata', 77.59], ['Chennai', 'India', 'Asia/Kolkata', 80.27],
    ['Kolkata', 'India', 'Asia/Kolkata', 88.36], ['Colombo', 'Sri Lanka', 'Asia/Colombo', 79.86],
    ['Dhaka', 'Bangladesh', 'Asia/Dhaka', 90.41], ['Karachi', 'Pakistan', 'Asia/Karachi', 67.01],
    ['Dubai', 'UAE', 'Asia/Dubai', 55.27], ['Riyadh', 'Saudi Arabia', 'Asia/Riyadh', 46.68],
    ['Istanbul', 'Turkey', 'Europe/Istanbul', 28.98],
    ['Sydney', 'Australia', 'Australia/Sydney', 151.21], ['Melbourne', 'Australia', 'Australia/Melbourne', 144.96],
    ['Brisbane', 'Australia', 'Australia/Brisbane', 153.03], ['Perth', 'Australia', 'Australia/Perth', 115.86],
    ['Auckland', 'New Zealand', 'Pacific/Auckland', 174.76],
    ['London', 'UK', 'Europe/London', -0.13], ['Paris', 'France', 'Europe/Paris', 2.35],
    ['Berlin', 'Germany', 'Europe/Berlin', 13.40], ['Amsterdam', 'Netherlands', 'Europe/Amsterdam', 4.90],
    ['Zurich', 'Switzerland', 'Europe/Zurich', 8.54], ['Madrid', 'Spain', 'Europe/Madrid', -3.70],
    ['Rome', 'Italy', 'Europe/Rome', 12.50], ['Moscow', 'Russia', 'Europe/Moscow', 37.62],
    ['New York', 'USA', 'America/New_York', -74.01], ['Boston', 'USA', 'America/New_York', -71.06],
    ['Chicago', 'USA', 'America/Chicago', -87.63], ['Houston', 'USA', 'America/Chicago', -95.37],
    ['Los Angeles', 'USA', 'America/Los_Angeles', -118.24], ['San Francisco', 'USA', 'America/Los_Angeles', -122.42],
    ['Seattle', 'USA', 'America/Los_Angeles', -122.33], ['Honolulu', 'USA', 'Pacific/Honolulu', -157.86],
    ['Toronto', 'Canada', 'America/Toronto', -79.38], ['Vancouver', 'Canada', 'America/Vancouver', -123.12],
    ['Mexico City', 'Mexico', 'America/Mexico_City', -99.13], ['Sao Paulo', 'Brazil', 'America/Sao_Paulo', -46.63],
    ['Johannesburg', 'South Africa', 'Africa/Johannesburg', 28.05], ['Cairo', 'Egypt', 'Africa/Cairo', 31.24]
  ];
  return rows.map(function (r) { return { name: r[0], country: r[1], tz: r[2], lon: r[3] }; });
});
