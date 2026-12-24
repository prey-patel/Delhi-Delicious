'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import Link from 'next/link';
import { Star, Search, RefreshCw, Eye, MessageSquare, AlertTriangle, Calendar, ShoppingBag, Clock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {QuietState} from '../service-art';
import {useLocale} from 'next-intl';

type Review = {
  id: string;
  rating: number;
  comment: string | null;
  created_at: string;
  order_id: string;
  orders: {
    id: string;
    reference_code: string;
    customer_name: string;
    customer_email: string | null;
    customer_phone: string | null;
    order_type: 'delivery' | 'takeaway' | 'dine_in';
    status: string;
    total_amount: number;
  } | null;
};

type Props = {
  initialReviews: Review[];
};

export default function ReviewsDashboard({ initialReviews }: Props) {
  const pl=useLocale()==='pl';
  const router = useRouter();
  const [reviews, setReviews] = useState<Review[]>(initialReviews);
  const [search, setSearch] = useState('');
  const [ratingFilter, setRatingFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');

  // Real-time listener for reviews
  useEffect(() => {
    setReviews(initialReviews);
  }, [initialReviews]);

  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel('realtime-admin-reviews')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'reviews' },
        () => {
          router.refresh();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [router]);

  // Calculate metrics
  const totalCount = reviews.length;
  const avgRating = totalCount > 0 
    ? (reviews.reduce((acc, curr) => acc + curr.rating, 0) / totalCount).toFixed(1)
    : '0.0';

  const countsByStar = {
    5: reviews.filter(r => r.rating === 5).length,
    4: reviews.filter(r => r.rating === 4).length,
    3: reviews.filter(r => r.rating === 3).length,
    2: reviews.filter(r => r.rating === 2).length,
    1: reviews.filter(r => r.rating === 1).length,
  };

  const alertReviewsCount = countsByStar[1] + countsByStar[2];

  // Filters logic
  const filteredReviews = reviews.filter((review) => {
    const customer = review.orders?.customer_name || '';
    const email = review.orders?.customer_email || '';
    const phone = review.orders?.customer_phone || '';
    const comment = review.comment || '';
    const refCode = review.orders?.reference_code || '';
    const matchesSearch = 
      customer.toLowerCase().includes(search.toLowerCase()) ||
      email.toLowerCase().includes(search.toLowerCase()) ||
      phone.includes(search) ||
      comment.toLowerCase().includes(search.toLowerCase()) ||
      refCode.toLowerCase().replace('-','').includes(search.toLowerCase().replace(/[# -]/g,''));

    const matchesRating = ratingFilter === 'all' || review.rating.toString() === ratingFilter;
    const matchesType = typeFilter === 'all' || review.orders?.order_type === typeFilter;

    return matchesSearch && matchesRating && matchesType;
  });

  const handleResetFilters = () => {
    setSearch('');
    setRatingFilter('all');
    setTypeFilter('all');
  };

  return (
    <div className="space-y-6 text-left font-sans">
      
      {/* Header */}
      <div className="flex justify-between items-center border-b border-border pb-4">
        <div>
          <h1 className="text-2xl font-serif font-black tracking-widest text-primary uppercase">
            {pl?'Opinie':'Reviews'}
          </h1>
          <p className="text-xs text-muted-foreground/80 mt-1">
            {pl?'Opinie po realizacji zamówień':'Feedback from completed orders'}
          </p>
        </div>
        <Button
          onClick={() => router.refresh()}
          className="border border-border bg-transparent hover:bg-muted text-muted-foreground text-xs uppercase tracking-wider px-3.5 py-1.5 flex items-center gap-1.5"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh
        </Button>
      </div>

      <div className="folio reviews-desk">
        <aside>
          <div className="stars-total"><Star fill="currentColor" size={23}/>{totalCount?avgRating:'—'} <small>/ 5 · {totalCount} {pl?'opinii':'reviews'}</small></div>
          {[5,4,3,2,1].map(n=>{
            const count=countsByStar[n as keyof typeof countsByStar];
            return <button className="stars-line" key={n} aria-pressed={ratingFilter===String(n)} onClick={()=>setRatingFilter(ratingFilter===String(n)?'all':String(n))}>
              {n} <Star size={14}/><span><i style={{width:(100*count/Math.max(1,totalCount))+'%'}}/></span>{count}
            </button>
          })}
          <dl className="folio-facts">
            <div><dt>{pl?'Oceny 1–2':'Rated 1–2'}</dt><dd>{alertReviewsCount}</dd></div>
            <div><dt>{pl?'Oceny 4–5':'Rated 4–5'}</dt><dd>{totalCount?Math.round((countsByStar[4]+countsByStar[5])*100/totalCount)+'%':'—'}</dd></div>
          </dl>
        </aside>
        <section>
      {/* Filters Bar */}
      <div className="filter-line">
        
        {/* Search */}
        <div className="relative w-full xl:flex-1">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground/70" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by customer name, comments, or short order code..."
            className="w-full bg-background border border-border rounded pl-10 pr-4 py-2 text-xs text-foreground placeholder:text-muted-foreground/60 outline-none focus:border-primary focus:ring-1 focus:ring-primary"
          />
        </div>

        {/* Rating Filter */}
        <div className="w-full xl:w-44 space-y-1">
          <select
            value={ratingFilter}
            onChange={(e) => setRatingFilter(e.target.value)}
            className="w-full bg-background border border-border rounded px-2.5 py-2 text-xs text-foreground cursor-pointer focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary"
          >
            <option value="all">All Ratings</option>
            <option value="5">5 Stars ⭐⭐⭐⭐⭐</option>
            <option value="4">4 Stars ⭐⭐⭐⭐</option>
            <option value="3">3 Stars ⭐⭐⭐</option>
            <option value="2">2 Stars ⭐⭐</option>
            <option value="1">1 Star ⭐</option>
          </select>
        </div>

        {/* Type Filter */}
        <div className="w-full xl:w-44 space-y-1">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="w-full bg-background border border-border rounded px-2.5 py-2 text-xs text-foreground cursor-pointer focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary"
          >
            <option value="all">All Order Types</option>
            <option value="delivery">Delivery Only</option>
            <option value="takeaway">Takeaway Only</option>
            <option value="dine_in">Dine-In Only</option>
          </select>
        </div>

        {/* Reset Actions */}
        <div className="flex gap-2 w-full xl:w-auto pt-2 xl:pt-0 justify-end xl:ml-auto">
          <Button
            onClick={handleResetFilters}
            className="border border-border bg-transparent hover:bg-muted text-muted-foreground text-xs uppercase tracking-wider px-4 py-2"
          >
            Reset
          </Button>
        </div>
      </div>


        {!filteredReviews.length?<QuietState scene="people" title={pl?'Brak opinii':'No reviews here'}>
          {totalCount>0&&<button onClick={handleResetFilters}>{pl?'Wyczyść filtry':'Clear filters'}</button>}
        </QuietState>:filteredReviews.map(r=><article className="review-line" key={r.id}>
          <div><strong>{r.orders?.customer_name||(pl?'Gość':'Guest')}</strong>
            <span aria-label={r.rating+'/5'}>{[1,2,3,4,5].map(n=><Star key={n} size={16} fill={n<=r.rating?'currentColor':'none'}/>)}</span>
            <time>{new Date(r.created_at).toLocaleString(pl?'pl-PL':'en-GB',{timeZone:'Europe/Warsaw'})}</time>
          </div>
          {r.comment&&<p>{r.comment}</p>}
          <footer>{r.orders?.customer_email||r.orders?.customer_phone}
          {r.orders&&<Link href={'/admin/orders/'+r.orders.id}>#{r.orders.reference_code} · {r.orders.order_type} · {r.orders.total_amount} zł ↗</Link>}</footer>
        </article>)}
        </section>
      </div>
    </div>
  )
}
