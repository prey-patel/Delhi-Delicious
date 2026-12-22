// Public fallback values when the restaurant settings service is unavailable.
const street = 'Władysława Sikorskiego 33/48';
const city = 'Ząbki';
const postalCode = '05-091';

export const restaurant = {
  name: 'Delhi Delicious',
  street,
  city,
  postalCode,
  address: [street, postalCode + ' ' + city, 'Poland'].join(', '),
  phone: '739683485',
  email: 'admin.pysznedelhi@gmail.com',
};
