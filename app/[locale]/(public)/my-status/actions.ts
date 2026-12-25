'use server';

import {isReservationReference, normalizeReference} from '@/lib/tracking';
import {recentTracking} from '@/lib/recent-tracking';
import { createAdminClient } from '@/lib/supabase/admin';
import { isRateLimited, hashRateLimitIdentifier } from '@/lib/security/rate-limit';
import { headers } from 'next/headers';

const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function verifyContactInfo(
  input: string,
  recordEmail: string | null,
  recordPhone: string | null
): boolean {
  const cleanInput = input.trim().toLowerCase();
  
  if (recordEmail && cleanInput === recordEmail.trim().toLowerCase()) {
    return true;
  }

  const inputDigits = cleanInput.replace(/\D/g, '');
  if (/^[+0-9() .-]+$/.test(cleanInput) && inputDigits.length >= 6 && recordPhone) {
    const recordDigits = recordPhone.replace(/\D/g, '');
    if (recordDigits === inputDigits || (recordDigits.length===11 && recordDigits==='48'+inputDigits) || (inputDigits.length===11 && inputDigits==='48'+recordDigits)) {
      return true;
    }
  }

  return false;
}

export async function lookupStatusAction(
  rawToken: string,
  locale: 'pl' | 'en',
  emailOrPhone?: string
) {
  try {
    const token = rawToken.trim().replace(/^#/, '').trim();
    const isUuid = uuidRegex.test(token);
    const isShortCode = /^[0-9a-f]{8}$/i.test(token);

    const reference=normalizeReference(token);
    if (!isUuid && !isShortCode && !reference) {
      return {
        success: false,
        error: locale === 'pl' 
          ? 'Wprowadź poprawny numer referencyjny (np. D261225X4R).' 
          : 'Please enter a valid reference number (e.g. D261225X4R).'
      };
    }

    // 1. Secure Rate Limiting by Hashed IP
    const headersList = await headers();
    const ip = headersList.get('x-forwarded-for')?.split(',')[0] || headersList.get('x-real-ip') || '127.0.0.1';
    const secret = process.env.ORDER_IP_HASH_SECRET;
    if (!secret) {
      console.error('ERROR: ORDER_IP_HASH_SECRET is missing in environment!');
      return {
        success: false,
        error: locale === 'pl'
          ? 'Wystąpił błąd konfiguracji serwera.'
          : 'Server configuration error.'
      };
    }
    const isReservation = isReservationReference(reference);
    const bucket = isReservation ? 'reservation_status_lookup' : 'order_status_lookup';
    const ipHash = hashRateLimitIdentifier(bucket, secret, ip);
    const rateCheck = await isRateLimited(ipHash, bucket, 30, 60, { failClosed: false });
      if (rateCheck.limited) {
        return {
          success: false,
          error: locale === 'pl'
            ? 'Zbyt wiele prób wyszukiwania. Spróbuj ponownie później.'
            : 'Too many lookup attempts. Please try again later.'
        };
      }


    const adminClient = createAdminClient();
    const device = reference ? (await recentTracking()).find(e=>e.code===reference) : undefined;
    if(!isUuid && !device && !emailOrPhone?.trim()){
      return {success:false,requiresVerification:true};
    }
    const tables:('orders'|'reservations')[]=reference
      ? [isReservation?'reservations':'orders'] : ['orders','reservations'];
    for(const table of tables){
      const query=adminClient.from(table).select('id, token, customer_email, customer_phone');
      if(reference)query.eq('reference_code',reference);
      else if(isUuid)query.or(`id.eq.${token},token.eq.${token}`);
      else {
        const start=token.toLowerCase()+'-0000-0000-0000-000000000000';
        const end=token.toLowerCase()+'-ffff-ffff-ffff-ffffffffffff';
        query.or(`and(id.gte.${start},id.lte.${end}),and(token.gte.${start},token.lte.${end})`);
      }
      const {data:record,error}=await query.maybeSingle();
      if(error||!record)continue;
      const privateToken=isUuid&&token.toLowerCase()===record.token;
      if(!privateToken && device?.token!==record.token){
        if(!emailOrPhone?.trim())return {success:false,requiresVerification:true};
        if(!verifyContactInfo(emailOrPhone,record.customer_email,record.customer_phone))continue;
      }
      return {success:true,type:table==='orders'?'order':'reservation',id:record.id,token:record.token};
    }
    return {success:false,error:locale==='pl'
      ?'Sprawdź kod i dane kontaktowe. Zamówienia bez danych kontaktowych sprawdzisz na urządzeniu użytym do zamówienia.'
      :'Check the code and contact details. For orders without contact details, use the device you ordered on.'};
  } catch (err: any) {
    console.error('Lookup status action error:', err);
    return {
      success: false,
      error: locale === 'pl' ? 'Wystąpił błąd podczas wyszukiwania.' : 'An error occurred during lookup.'
    };
  }
}
